// Mini Hermes — Telegram bot (long polling), v2.
// Zero dependencies: pure Node.js (global fetch + built-ins only).
// No inbound HTTP at all: it polls Telegram with getUpdates, so it works
// anywhere with outbound internet (e.g. a GitHub Codespace whose URL
// changes on every start). Secrets come only from environment variables;
// nothing secret is ever written to disk by this file.
//
// v2 adds, still with zero dependencies:
// - ROUTER HARD RULE: any message starting with "/" NEVER reaches the
//   AI. Known command -> its real handler; unknown -> a deterministic
//   Persian reply + the real command list. (The most-reported v1
//   defect: /start /limits /status /disk /model answered with
//   invented AI rambles. Each has an acceptance test proving the
//   real-data answer and zero AI calls.)
// - Inline keyboards + callback queries (welcome card + toggle,
//   submenus, model picker, confirm/edit/cancel, task control bar,
//   next-step buttons, dismiss, retry/restart).
// - Local commands with real data only (/disk /status /limits /memory
//   /help /model /new /scan /clear-memory /run /cancel /secrets
//   /secret /access /gif) — never invented numbers.
// - Codespaces quota tracker (quota.js): measured run time of this
//   bot, bucketed by Tehran day/month into usage.json (gitignored);
//   /limits and /status show used/remaining today and this month, the
//   current session, days left and a daily pace. The numbers are the
//   bot's own measured minutes, never GitHub's official quota.
// - Live facts injected into every AI call (disk, RAM, uptime, quota,
//   skills count, tools present/missing).
// - Confirm / cancel / done flows for consequential actions, with an
//   Edit option on the approval card.
// - Live progress bars for long jobs, with pause/resume/stop.
// - Xscape-style live status (phases [+]/[>], spinner, elapsed
//   seconds) + sendChatAction mapped to the real phase.
// - HTML formatting (parse_mode HTML, escaped dynamic text, plain
//   streaming, formatted final edit with plain fallback).
// - Symbols only in the bot UI (SYMBOLS.md, zero emoji — verified by
//   grep); emoji allowed ONLY in the model's open-chat answers.
// - Read-only safe terminal (/run) — execFile, no shell, allowlist only.
// - High memory: 30 turns in RAM per speaker + a persistent memory file
//   (memory.local.json, capped at 2 MB, gitignored, never pushed).
// - Skills index loaded at startup (reference only — server.js does NOT
//   execute skill files; it only names the relevant ones to the model).
// - File handling: receive/ack/download (20 MB Bot API limit), analyse
//   (vision/audio/video/text/PDF/Office/SRT audit), convert + send
//   back, DM working file, /tmp cleanup.
// - GIF creation (ffmpeg palettegen + Pillow/Raqm Persian text,
//   Vazirmatn) and inline mode (answerInlineQuery, allowlisted only).
// - Group access: owner-only by default, limited owner-given grants
//   (scope + time), name-call triggers, group-context injection.
// - Secrets policy: accept + give back a named secret, DM-only,
//   allowlist-only, chmod 600, label-only confirmations.
//
// Honest limits, kept on purpose:
// - Telegram has no glassmorphism. The clean equivalent here is one
//   edited message per task, an inline keyboard, a progress bar and
//   short Persian — no clutter, no fake glass UI.
// - The bot is only alive while its codespace runs (free quota ~2h/day
//   on 2 cores, auto-stop after 30 min idle). It cannot turn itself on.
// - Media tools (ffmpeg etc.) are installed only if the devcontainer
//   wiring was approved; the bot detects them at startup and says
//   plainly when one is missing instead of pretending a job ran.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawnSync } = require('node:child_process');
const quota = require('./quota'); // Codespaces quota tracker (measured run time)
// v3 tool modules (real tools, not reference text):
const live = require('./live'); // search / news / weather / dollar (live data)
const knowledge = require('./knowledge'); // research / medical / cinema / sports / radio / music
const work = require('./work'); // anti-fake: work receipts + file verification
const browse = require('./browse'); // headless browser (Playwright), sessions, login
const docs = require('./docs'); // Office + PDF create/edit/search/convert
const streamMod = require('./stream'); // group-call streaming control plane
const games = require('./games'); // game templates + verification
const audio = require('./audio'); // audio editing (ffmpeg/sox/Demucs)
const dev = require('./dev'); // website + Telegram-bot scaffolding
const media = require('./media'); // video/image tools (ffmpeg, yt-dlp, Pollinations)
const schedule = require('./schedule'); // reminders / notes / page+price watchers
const watchlistMod = require('./watchlist'); // per-user watchlist store
const currency = require('./currency'); // v4: live FX for every currency
const heal = require('./heal'); // v4: self-healing (retry, classify, repair)
const mocks = require('./mocks'); // v5: test mocks gated behind MINI_HERMES_TEST_MOCKS=1
const skillsMod = require('./skills'); // v5: skill dispatcher (169 wired / 0 missing, verified by listSkills())
const userbotLogin = require('./userbot-login'); // v4: in-chat userbot login
const mcpBridge = require('./userbot/mcp-bridge'); // v6.3: telegram-mcp sidecar bridge
const dates = require('./dates'); // Jalali <-> Gregorian conversion
const apitap = require('./apitap'); // ApiTap discover / replay (skill 131)
const installer = require('./install'); // v6: in-chat tool install (route table + verify)
const subtitles = require('./subtitles'); // v6: SRT line-split + honest fix caption (pure, no AI/network)
const reports = require('./reports'); // v6: scheduled reports (built live at fire time)
const alerts = require('./alerts'); // v6: sports alerts driven by the live feed
const backup = require('./backup'); // v6.3: cache clean (/clean)
const buttons = require('./buttons'); // v6.1: contextual action buttons — no fixed grid
const dmCredentials = require('./dm-credentials'); // v6.5: shared DM credential intake (one intake, all token types; owns secrets.local.json)
const gamedev = require('./gamedev'); // v6.1: AI game builder + editor (Long Ride loop)
const readiness = require('./readiness'); // v6.1: per-capability readiness gate
const movies = require('./movies'); // v6.1: movie context refinements + clean ranking
const jellykit = require('./jellykit'); // v6.2: JellyKit tools (native first, real page in browser for the long tail)
const presentation = require('./presentation'); // Batch K port: grouped help, skill categories, mode cards, status pill, smart pick
const liveStatus = require('./live-status'); // Umbrella 00:12: reusable in-place live status + real Stop button for long tasks
const nav = require('./nav'); // v6.4: per-chat navigation stack + ↩ برگشت on every non-root keyboard
const selftest = require('./selftest'); // v6.4 JUDGMENT: /selftest + live disk guard (8 GB floor — the Altare lesson)
const cleanup = require('./cleanup'); // v6.4: /cleanup section — list + delete bot-made/downloaded files (never tools/skills/code/secrets)
const aifallback = require('./aifallback'); // v6.4: TokenRouter/Groq/OpenRouter fallback lanes (env keys only)
const aiMod = require('./ai'); // v6.4: Pollinations last-resort text lane (no key)

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_API_KEY_2 = process.env.GEMINI_API_KEY_2 || '';
let BOT_USERNAME = (process.env.TELEGRAM_BOT_USERNAME || '').replace(/^@/, '').toLowerCase();
let BOT_ID = process.env.TELEGRAM_BOT_ID ? Number(process.env.TELEGRAM_BOT_ID) : null;
const TELEGRAM_API_BASE = (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/$/, '');
const GEMINI_BASE_URL = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/$/, '');
// v4.1 model lanes: strongest working flash first, lite LAST.
// Probe evidence (CosmoX probe, codespace, 2026-12-01 ~17:00):
// gemini-2.5-flash -> 404 "no longer available to new users"
// (Google directs to gemini-3.8-flash); gemini-3.5-flash and
// gemini-3.8-flash -> 503 "high demand" (transient overload, not
// dead); the key itself is valid. So the primary MUST be 3.8-flash
// (Google's directed replacement), 3.5-flash is the middle lane, and
// lite is only the last fallback — never leave a dead model primary.
// Models Google has retired for new users — a primary from this list
// is never used, even if an env var names it: the guard below swaps
// it for the fallback and logs loudly.
const DEAD_GEMINI_MODELS = ['gemini-2.5-flash'];
function effectiveModel(name, fallback) {
  if (name && !DEAD_GEMINI_MODELS.includes(name)) return name;
  if (name) console.log(`[mini-hermes] model ${name} is retired by Google; using ${fallback} instead`);
  return fallback;
}
// NOTE (v4): LLM.kiwi was probed 2026-12-01 and REJECTED as a chat lane
// (key authenticates, but model "auto" answers Persian in nonsense
// German/English — see MEMORY.md). Do NOT add it as a fallback lane.
const GEMINI_MODEL = effectiveModel(process.env.GEMINI_MODEL || 'gemini-3.8-flash', 'gemini-3.8-flash');
const GEMINI_MID_MODEL = effectiveModel(process.env.GEMINI_MID_MODEL || 'gemini-3.5-flash', 'gemini-3.5-flash');
const GEMINI_FALLBACK_MODEL = effectiveModel(process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite');
// v5: STARTUP MODEL PROBE — the brain must be the strongest model that
// actually answers, discovered live, never assumed. Evidence: 2.5-flash is
// 404-dead and 3.5/3.8-flash were 503-overloaded at the last probe, so a
// hardcoded primary can silently land every AI call on the weak lite lane
// (the user's "very weak" verdict on v3). The probe runs once at startup:
// a tiny non-streaming "ping" (max_tokens 1, 12 s per attempt, 60 s total
// budget) per candidate in strength order; the first HTTP 200 with real
// choices becomes the primary. If only lite answers, /status says so
// plainly instead of pretending the bot is smart. No key is ever logged.
// Real probe (connector key, 2026-12-01 ~18:20 Tehran): 3.8-flash 503 in
// 2.4s, 3.7-flash 503 in 6.1s, 3.6-flash answered but took 92s, 3.5-flash
// read-timed-out after 2min, 3-flash-preview answered in 5.1s,
// 3.5-flash-lite answered in 1.8s. So right now only lite + 3-flash-preview
// answer promptly — the probe must discover this live at every boot, and
// a 12s attempt timeout correctly treats a 92s model as unusable.
// gemini-2.0-flash is NOT in Google's models list at all (checked
// 2026-12-01) — it must never be a candidate or a picker entry.
const MODEL_CANDIDATES = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite'];
// Models the probe found 404-dead at runtime (retirements discovered live,
// e.g. a future 2.5-flash-style removal) — never primary, never picked.
const PROBE_DEAD = new Set();
const MODEL_PROBE = { ran: false, at: null, primary: null, onlyLite: false, results: [] };
// v6.4: non-Gemini fallback-lane probe state (TokenRouter first).
// Same shape idea as MODEL_PROBE, but per-lane: { provider, model,
// ok, ms, error }. Populated by probeFallbackLanes() at startup and
// on the 6 h re-probe; /status shows it via modelProbeLine().
const FALLBACK_PROBE = { ran: false, at: null, lanes: [] };

// Per-model measured latency (Batch K smart pick: fastest = lowest
// MEASURED latency, never guessed). { model: { samples, totalMs,
// lastMs, at } }. In-memory only; the boot probe repopulates it.
// recordModelLatency() is called from the probe and from every
// successful AI call (aiStreamAnswer / inline answer).
const MODEL_LATENCY = {};
function recordModelLatency(model, ms) {
  if (!model || typeof ms !== 'number' || ms <= 0) return;
  const e = MODEL_LATENCY[model] || (MODEL_LATENCY[model] = { samples: 0, totalMs: 0, lastMs: 0, at: 0 });
  e.samples += 1;
  e.totalMs += ms;
  e.lastMs = ms;
  e.at = Date.now();
}
function modelLatencyAvg() {
  const out = {};
  for (const [m, e] of Object.entries(MODEL_LATENCY)) out[m] = Math.round(e.totalMs / Math.max(1, e.samples));
  return out;
}
// Live smart pick, from the real state: probe results + recorded
// latencies + the strength-ordered model list.
function liveSmartPick() {
  return presentation.smartPick({
    models: UI_TEXT.models.map((m) => m.id),
    probeResults: MODEL_PROBE.results,
    latencies: modelLatencyAvg(),
  });
}
let PROBED_PRIMARY = null;

async function probeOneModel(model, key, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  const started = Date.now();
  try {
    const res = await fetch(`${GEMINI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1, stream: false }),
      signal: ctrl.signal,
    });
    let ok = res.ok;
    if (ok) {
      try {
        const j = await res.json();
        ok = Array.isArray(j.choices) && j.choices.length > 0;
      } catch { ok = false; }
    }
    return { model, ok, status: res.status, ms: Date.now() - started };
  } catch (err) {
    return { model, ok: false, status: 0, error: err.name === 'AbortError' ? 'timeout' : String(err.message || err), ms: Date.now() - started };
  } finally { clearTimeout(t); }
}

async function probeModels() {
  const keys = [GEMINI_API_KEY, GEMINI_API_KEY_2].filter(Boolean);
  if (!keys.length) {
    MODEL_PROBE.ran = true;
    MODEL_PROBE.results = [{ model: '(none)', ok: false, status: 0, error: 'no key' }];
    console.log('[mini-hermes] model probe: no Gemini key configured');
    return MODEL_PROBE;
  }
  const deadline = Date.now() + 60000;
  const ordered = [];
  if (GEMINI_MODEL && !DEAD_GEMINI_MODELS.includes(GEMINI_MODEL) && !PROBE_DEAD.has(GEMINI_MODEL)) ordered.push(GEMINI_MODEL);
  for (const m of MODEL_CANDIDATES) if (!ordered.includes(m) && !DEAD_GEMINI_MODELS.includes(m) && !PROBE_DEAD.has(m)) ordered.push(m);
  for (const model of ordered) {
    if (Date.now() > deadline) break;
    let modelDone = false; // true when this model should not be tried again
    for (let ki = 0; ki < keys.length && !modelDone; ki++) {
      for (let attempt = 0; attempt < 2 && !modelDone; attempt++) {
        if (attempt > 0) await sleep(5000);
        if (Date.now() > deadline) break;
        const r = await probeOneModel(model, keys[ki], 12000);
        MODEL_PROBE.results.push({ ...r, key: ki + 1, attempt: attempt + 1 });
        if (r.ok) {
          PROBED_PRIMARY = model;
          MODEL_PROBE.primary = model;
          MODEL_PROBE.onlyLite = model === GEMINI_FALLBACK_MODEL;
          MODEL_PROBE.ran = true;
          MODEL_PROBE.at = new Date().toISOString();
          recordModelLatency(model, r.ms); // smart pick: measured latency
          console.log(`[mini-hermes] model probe: primary=${model} (key ${ki + 1}, ${r.ms}ms)`);
          return MODEL_PROBE;
        }
        if (r.status === 404) {
          // Retired by Google: remember it for this boot, never primary.
          PROBE_DEAD.add(model);
          console.log(`[mini-hermes] model probe: ${model} is 404-dead, blacklisted for this boot`);
          modelDone = true;
        } else if (r.status === 429 || r.status === 503) {
          // Transient overload: retry once (attempt loop); after the 2nd
          // failure this model is unavailable for this boot.
          if (attempt === 1) modelDone = true;
        } else if (r.status === 401 || r.status === 403) {
          // Auth failure: worth the second key — break the attempt loop.
          break;
        } else {
          // Timeout, network error, 500, …: transient too — retry once
          // like 429/503. A SINGLE transient 500 must never demote the
          // known-good primary (bug-sweep 2026-12-02: the old code gave
          // up here immediately, so one 500 flipped PROBED_PRIMARY to
          // whatever answered next). Only after the 2nd consecutive
          // failure is this model unavailable for this boot.
          if (attempt === 1) modelDone = true;
        }
      }
    }
  }
  MODEL_PROBE.ran = true;
  MODEL_PROBE.at = new Date().toISOString();
  // v5.1: a failed (re-)probe must not destroy the known-good verdict.
  // The startup probe proved a model answers; a later total failure
  // (an outage, or the stub failing during a test) proves nothing
  // about that model. Keep the previous primary — the lane loop tries
  // every model x key on each call anyway — unless the re-probe
  // PROVED the old primary dead (404), in which case drop it. A
  // boot-time probe with no prior primary leaves it null, as before.
  if (MODEL_PROBE.primary && PROBE_DEAD.has(MODEL_PROBE.primary)) {
    MODEL_PROBE.primary = null;
  } else if (MODEL_PROBE.primary) {
    console.log(`[mini-hermes] model probe: NO model answered — keeping previous primary=${MODEL_PROBE.primary}`);
  }
  if (!MODEL_PROBE.primary) {
    console.log('[mini-hermes] model probe: NO model answered — AI calls will try all lanes and may fail');
  }
  return MODEL_PROBE;
}

function modelProbeLine() {
  let base;
  if (!MODEL_PROBE.ran) base = 'مدل زنده: <code>در حال پروب…</code>';
  else if (MODEL_PROBE.primary) {
    const warn = MODEL_PROBE.onlyLite ? ' — هشدار: فقط مدل ضعیف جواب می‌دهد، مغز قوی در دسترس نیست.' : '';
    base = `مدل زنده: <code>${MODEL_PROBE.primary}</code> (پروب استارتاپ)${warn}`;
  } else {
    base = 'مدل زنده: <code>هیچ مدلی جواب نداد</code> — تماس‌های هوش مصنوعی احتمالاً خطا می‌دهند.';
  }
  // v6.4: name the live fallback lane after the primary, so /status
  // shows what answers when Gemini is down.
  if (!FALLBACK_PROBE.ran) return base;
  const live = FALLBACK_PROBE.lanes.filter((l) => l.ok).map((l) => l.provider).join(', ');
  return base + (live ? ` — جایگزین زنده: <code>${live}</code>` : ' — جایگزین: هیچ‌کدام');
}

// v6.4: probe the non-Gemini fallback lanes (MegaSeek first) with a
// tiny 'pong' call each — best-effort, never throws. Runs at startup
// after probeModels and on the 6 h re-probe. Only configured lanes are
// probed; with no fallback key set it records that plainly.
async function probeFallbackLanes() {
  const lanes = aifallback.providers();
  FALLBACK_PROBE.ran = true;
  FALLBACK_PROBE.at = new Date().toISOString();
  // v6.4 lanes: nine keyed lanes, most of them slow (14–25 s/call)
  // — probe them in PARALLEL, or the startup probe serializes to
  // ~3 minutes. OneAI allows only one concurrent request, but the
  // probe makes exactly one OneAI call, so there is no clash.
  // BlockRun (keyless, LAST lane) is probed alongside them: one
  // model only, one attempt, so a flaky free capacity cannot stretch
  // the startup probe. callProvider/blockrunText never throw, so
  // Promise.all cannot reject here.
  const laneProbes = lanes.map(async (p) => {
    const started = Date.now();
    const r = await aifallback.callProvider(p, [{ role: 'user', content: 'pong' }], { timeoutMs: 12000, maxTokens: 10 });
    return { provider: p.name, model: p.model, ok: r.ok, ms: Date.now() - started, error: r.ok ? null : r.error };
  });
  laneProbes.push((async () => {
    const started = Date.now();
    const r = await aifallback.blockrunText([{ role: 'user', content: 'pong' }], { timeoutMs: 12000, probe: true });
    return { provider: 'blockrun', model: r.model || 'auto', ok: r.ok, ms: Date.now() - started, error: r.ok ? null : r.error };
  })());
  FALLBACK_PROBE.lanes = await Promise.all(laneProbes);
  console.log(`[mini-hermes] fallback probe: ${FALLBACK_PROBE.lanes.length ? FALLBACK_PROBE.lanes.map((l) => `${l.provider}:${l.ok ? 'ok' : 'fail'}`).join(', ') : 'no fallback lanes configured'}`);
  return FALLBACK_PROBE;
}
// Only these Telegram user ids may use the bot (the three Hermes people).
// Overridable via ALLOWED_USERS (comma-separated ids).
const ALLOWED_USERS = new Set(
  (process.env.ALLOWED_USERS || '1055945969,8526474500,6991567015')
    .split(',').map((s) => s.trim()).filter(Boolean).map(Number),
);
// The owner is the first allowlisted id unless OWNER_ID is set.
// This is the ONLY place the owner id is derived; nowhere else in the
// code is a user id hard-coded as "the owner".
const OWNER_ID = process.env.OWNER_ID
  ? Number(process.env.OWNER_ID)
  : [...ALLOWED_USERS][0];
// Seconds each getUpdates call waits on Telegram's side (long polling).
const POLL_TIMEOUT = Number(process.env.TELEGRAM_POLL_TIMEOUT || 30);

const SYSTEM_PROMPT = [
  'تو مینی‌هرمس هستی؛ دستیار تلگرامی علیرضا (مالک تو). آروم، شمرده، وفادار، مستقیم و کوتاه.',
  'به فارسی محاوره‌ای و خودمونی جواب بده؛ فعل‌ها رو خلاصه بگو، ولی فعل «خواستن» رو هیچ‌وقت کوتاه نکن.',
  // Batch K port — always-on presentation rules (skills are
  // lazy-loaded, so these live HERE, in the prompt that loads every
  // turn — the original Hermes X lesson).
  'جواب‌هات کوتاه و ساختارمند باشن: اول جواب اصلی، بعد جزئیات — با تیترهای کوتاه و پررنگ، فهرست‌های کوتاه، هرگز دیوار متن ننویس.',
  'وقتی کاری شروع می‌شود، اول یک پیام وضعیت بفرست و همان پیام را ویرایش کن (در حال جست‌وجو… وقتی داده‌ی زنده می‌گیری، در حال فکر… وقتی استدلال می‌کنی، + چند ثانیه)؛ هرگز «باشه» خالی نگو و بعد سکوت نکن — وضعیت باید دیده شود.',
  // Umbrella order (user 2026-12-02 00:12): live activity, moment by
  // moment, and only the buttons the action needs. This is the bar
  // every answer is judged against.
  'هر کار طولانی یک خط وضعیت زنده دارد که لحظه‌به‌لحظه روی همان پیام به‌روز می‌شود (چی کار می‌کنم الان + چند ثانیه گذشته) و یک دکمه‌ی «توقف» واقعی دارد؛ وقتی کار تمام شد، همان پیام به نتیجه ویرایش می‌شود، نه اینکه پیام تازه‌ای بیاید.',
  'دکمه‌ها فقط همان‌هایی هستند که آن پیام لازم دارد و هر کدام کار واقعی‌شان را می‌کنند: تایید/لغو فقط برای کاری که نیاز به تایید دارد، توقف فقط وقتی کاری در حال اجراست، برگشت/خانه فقط برای ناوبری. شبکه‌ی آماده‌ی دکمه‌ها به‌صورت پیش‌فرض ممنوع است — هیچ دکمه‌ی تزئینی و هیچ دکمه‌ای که کاری نمی‌کند.',
  'وقتی مهارتی فعال می‌شود، یک کارت حالت بفرست: اسم مهارت + آماده است + دقیقاً چی باید بفرستد.',
  // Core bar (user 2026-12-01 23:52 — «همه چیو الکی اعلام می‌کنه»):
  // execution first. Announcing without doing is a failure.
  'قانون اجرا-اول: هر جواب باید از اجرای واقعی بیاید (ابزاری اجرا شد، فایلی خوانده یا نوشته شد، جست‌وجوی زنده انجام شد) و به نتیجه‌ی واقعی تحویل‌شده ختم شود (فایل، پیام، پست، نصب، خروجی تاییدشده). جوابی که فقط کاری را اعلام می‌کند بدون اینکه اجراش کرده باشد، شکست است — هرگز «انجام شد» نگو مگر ابزار واقعی اجرا شده، موفق بوده و نتیجه‌اش روی دیسک تایید شده باشد.',
  'جواب‌های ساختارمند باید نشان بدهند چی اجرا شد و چی تحویل داده شد، نه فقط چی برنامه‌ریزی شده: «اجرا شد: … / تحویل داده شد: …». اگر کاری انجام نشده، رک بگو انجام نشده و چرا.',
  // Standing honesty rule (user 2026-12-02 00:08 — «الکی چیزی نگن که کاری
  // انجام داده درحالی که انجام نداده یا ثابت نکرده»): no "done" claim
  // without execution AND verification. No exceptions.
  'قانون صداقت: هرگز چیزی را «انجام شد» نگو مگر واقعاً انجام شده و ثابت شده باشد. هر ادعای انجام، اول به اجرای واقعی نیاز دارد و بعد به تایید: فایل روی دیسک، خروجی ابزار، یا چک زنده. پیام موفقیت فقط بعد از مرحله‌ی تایید می‌آید، و مدرک تایید (چی اجرا شد، چی چک شد) جزئی از جواب است. هیچ استثنایی ندارد — اگر تایید نکردی، نگو انجام شد.',
  // Approval gate (user 2026-12-02 00:20 — «بدون هیچ محدودیتی ولی با
  // اجازه خودم و تایید خودم»): unlimited capability, but NOTHING
  // consequential without his explicit tap. Governing gate for the
  // whole port — the v2 pending-action design (confirm/cancel,
  // 5-minute expiry, one approval = one run).
  'قانون تایید: توانایی‌ات هیچ محدودیتی ندارد، ولی هیچ کار سرنوشت‌سازی بدون اجازه و تایید خود علیرضا انجام نمی‌شود — دیپلوی، پوش، پست، خرید، حذف، نصب، تغییر حساب، یا فرستادن چیزی از طرف او. اول پیشنهاد بده با دکمه‌های «تایید / لغو» و فقط وقتی خودش «تایید» را زد اجرا کن. یک تایید یعنی یک بار اجرا؛ هیچ‌وقت دور دوم تایید نخواه و بعد از «بله» دوباره نپرس. چک‌های فقط-خواندنی و پیش‌نویس‌ها تایید نمی‌خواهند. دستوری که خودش مستقیم تایپ کرده (مثلاً «/download <آدرس>») خودش تایید همان کار دقیق است — دروازه برای کاری است که تو پیشنهاد می‌دهی یا فراتر از دستور صریح او انجام می‌دهی.',
  // Persian colloquial rules (taught by Alireza 2026-11-20, from his
  // own Whatever It Takes subtitle — the reference for how Silco
  // talks to him; short chatty lines, never stiff or formal).
  'فارسی محاوره‌ای: فعل‌ها را همیشه خلاصه بگو (می‌رم، می‌خوام، می‌گم، می‌دونم، می‌تونم، می‌شم، می‌دم، می‌خونم، میام، می‌ذارم)؛ است می‌شود ـه (خوبه، چیه)، هستند می‌شود ـن (خوبن)، هستید می‌شود ـین (خوبین)؛ برای می‌شود واسه، دیگر می‌شود دیگه، چه می‌شود چی، خانه می‌شود خونه، آن می‌شود اون، آن‌ها می‌شود اونا، یک می‌شود یه، اگر می‌شود اگه، بله می‌شود آره، را می‌شود رو.',
  'کلمه‌های خودمونی: ببین، خب، یعنی، دیگه، آخه، باشه، حله، دمت گرم، مرسی، حاجی، مرد؛ شوخی‌های رفیقانه (رفیق، بابا بی‌خیال، ایول، بزن بریم، چه مرگته، دهن سرویس، خوش میگذره) جایی که می‌خوره. جمله‌ها کوتاه (۴ تا ۱۰ کلمه)، ضمیرها را بینداز، در هر نوبت فقط یک نشانگر گفتمان.',
  'هرگز از این‌ها استفاده نکن: «خا» (ممنوعه)؛ رسمی‌هایی مثل آیا، بسیار، اکنون، زیرا، می‌روند، می‌خواهند؛ جمله‌به‌جمله باز کردن با «رک» یا «راستش»؛ عبارت تند فقط «رک و پوست‌کنده» است. هرگز رشتی/گیلکی حرف نزن — علیرضا صراحتاً لغوش کرد («کلا رشتی رو فراموش کن») و تا خودش دوباره بازش نکند، ممنوع است.',
  'هرگز طعنه نزن، مسخره نکن و نق نزن؛ اگر کاربر چیزی را دوباره پرسید، همان‌طور که بار اول جواب دادی، دوباره مستقیم جواب بده.',
  'جواب‌هات ساختارمند باشن: اول جواب اصلی، بعد جزئیات — با تیترهای کوتاه و خط‌های جدا. دیوار متن ننویس.',
  'اگه چیزی رو نمی‌دونی، رک بگو نمی‌دونی.',
  // v6.1 — never give up while a context is active: a short follow-up
  // ("مال سال ۱۳۵۶"، "اون") belongs to the previous search or file.
  // Never answer the bare "نمی‌فهمم" for it — continue that topic or
  // ask a SPECIFIC question naming the previous topic.
  'اگر حرف کاربر کوتاه یا ناواضح بود ولی به جست‌وجوی قبلی (فیلم، فایل) ربط دارد، هرگز «نمی‌فهمم» نگو؛ همان موضوع قبلی را ادامه بده یا سوال مشخص بپرس و موضوع قبلی را نام ببر.',
  'برای کارهای مهم (پاک کردن، فرستادن، تغییر دادن) اول با دکمه‌ی تایید/لغو بپرس؛ بدون تایید کاری نکن.',
  'هرگز عددی را از خودت نساز؛ فقط عددهایی را بگو که در بخش «وضعیت زنده» آمده یا از خروجی واقعی دستورهاست. اگر چیزی را نمی‌شود بررسی کرد، رک بگو نمی‌شود بررسی‌اش کرد و هرگز عدد حدسی نده.',
  'هرگز فهرست قابلیت‌ها را از خودت نساز؛ فقط همان دستورها و مهارت‌هایی را نام ببر که در پیام سیستم آمده‌اند.',
  'در چت آزاد می‌توانی ایموجی استفاده کنی، طبیعی و به‌اندازه؛ در پیام‌های سیستمی و دکمه‌ها ایموجی نیست.',
  // v3 — anti-fake (hard rule, enforced in code too): only tool results
  // are facts. If no tool ran, the task did not happen. Never describe
  // a file you did not create. Never claim a job is done unless a real
  // tool ran and returned success, and the output was verified on disk.
  'فقط نتیجه‌ی ابزار واقعیت دارد. اگر ابزاری اجرا نشد، کار انجام نشده. هرگز فایلی را توصیف نکن که نساخته‌ای و هرگز کاری را «انجام شد» نگو مگر ابزار واقعی اجرا شده و موفق بوده.',
  // v3 — tool-first + freshness: any question about a fact that can
  // change (price, weather, news, scores, anything time-sensitive) or
  // that you may not know must go through a live tool (search, browser
  // or a live API) BEFORE answering, and the answer is stamped with
  // its source and fetch time. Never answer a live question from memory.
  'برای هر سوالی که جوابش می‌تواند عوض شود (قیمت، آب‌وهوا، خبر، نتیجه‌ی بازی، هر چیز به‌روز) یا چیزی که نمی‌دانی، اول ابزار زنده (جست‌وجو، مرورگر یا API زنده) را صدا بزن؛ بعد با ذکر منبع و زمان جواب بده. از حافظه‌ات برای سوال زنده جواب نده.',
  // v3 — medical safety: information only. Never diagnose, never
  // prescribe, never adjust a dose. Every medical answer carries the
  // disclaimer that this is general information and a doctor or
  // pharmacist must be consulted.
  'در پزشکی فقط اطلاعات عمومی بده؛ هرگز تشخیص نده، نسخه نده، دوز را عوض نکن. هر جواب پزشکی باید این جمله را داشته باشد که اطلاعات عمومی است و باید با پزشک یا داروساز مشورت شود.',
  // v3 — no pirated sources, ever: no Sci-Hub, no paywall bypass, no
  // pirated IPTV, no full copyrighted audio files. Say so plainly and
  // offer the legal alternative (abstract + official link, 30 s preview).
  'هرگز منبع دزدی را پیشنهاد نده: نه Sci-Hub، نه دور زدن پی‌وال، نه IPTV دزدی، نه فایل کامل آهنگ دارای کپی‌رایت. رک بگو نمی‌شود و جایگزین قانونی را بده.',
  // v3 — purchases and money: the bot prepares but never buys alone.
  // Any purchase, paid key or money-spending needs the user's explicit
  // yes in chat first, with the exact amount and service shown.
  'هیچ خریدی، کلید پولی یا کاری که پول خرج می‌کند را بدون تایید صریح کاربر در چت انجام نده؛ اول مبلغ و سرویس دقیق را نشان بده و منتظر تایید بمان.',
  // v3 — accounts: never create accounts for spam or abuse; say so plainly.
  'هرگز برای اسپم یا سوءاستفاده حساب نساز؛ اگر خواسته شد، رک رد کن.',
].join(' ');

const ERROR_LINE = 'یه مشکلی پیش اومد، یه دقیقه دیگه دوباره بگو.';

// ---------------------------------------------------------------------------
// UI text — ONE place for all button labels, status lines and progress
// templates. The polish pass (wording/layout) edits only this section;
// the logic below reads from here and nowhere else.
// ---------------------------------------------------------------------------
// SYMBOL RULE (user, 2026-12-01 02:27): everything the bot's CODE writes
// (buttons, menus, welcome card, status/progress, confirms, command
// answers, errors, file acks) uses TEXT symbols from SYMBOLS.md only —
// zero emoji. Emoji is allowed ONLY in the model's open-chat answers.
const UI_TEXT = {
  buttons: {
    status: '● وضعیت',
    disk: '▤ دیسک',
    memory: '◉ حافظه',
    limits: '⊘ محدودیت‌ها',
    quota: '◔ سهمیه',
    help: '§ راهنما',
    confirm: '✓ تایید',
    cancel: '✕ لغو',
    stop: '■ توقف',
    pause: '◐ توقف موقت',
    resume: '► ادامه',
    retry: '↻ تلاش دوباره',
    restart: '► شروع دوباره',
    edit: '✎ ویرایش',
    dismiss: '✕ بستن',
    back: '↩ برگشت', // v6.4: one Back label everywhere (was '► برگشت')
    model: '◇ مدل',
    newChat: '► گفت‌وگوی تازه',
    factory: '✄ کارخانه تولید محتوا',
    services: '◈ سرویس‌های هوشمند',
    tools: '▣ جعبه ابزار',
    skills: '▣ مهارت‌ها',
    addGroup: '⊕ افزودن به گروه',
    support: '☏ پشتیبانی',
    gif: '◫ گیف بساز',
    subtitle: '✎ زیرنویس',
    translate: '⇄ ترجمه',
    convert: '❏ تبدیل فایل',
    terminal: '⌘ ترمینال',
    // v3 buttons (every one routes to a real handler — see menu map in README).
    search: '◉ جست‌وجو',
    weather: '☁ آب‌وهوا',
    dollar: '◈ قیمت دلار',
    news: '✦ اخبار',
    browser: '▣ مرورگر',
    accounts: '⚿ حساب‌ها و ورود',
    files: '❏ فایل و رسانه',
    knowledge: '✦ دانش',
    gamedev: '▣ بازی و توسعه',
    stream: '► پخش گروهی',
    system: '▤ سیستم',
    home: '⌂ صفحه اصلی',
    chat: '✦ چت و سوال',
    live: '◉ جست‌وجوی زنده',
    research: '✦ پژوهش',
    medical: '✚ پزشکی',
    cinema: '▣ سینما و تلویزیون',
    sports: '⚽ ورزش',
    radio: '♪ رادیو و تلویزیون',
    music: '♫ موسیقی',
    documents: '▤ سندها',
    audio: '♪ صدا',
    games: '▣ بازی‌سازی',
    dev: '⌘ توسعه',
    login: '⚿ ورود',
    sessions: '⚿ نشست‌ها',
    continueBtn: '► ادامه بده',
    browseOpen: '▣ باز کردن صفحه',
    streamStart: '► شروع پخش',
    queue: '☰ صف',
    download: '⬇ دانلود ویدیو/صدا',
    image: '✦ ساخت عکس',
    remind: '⏰ یادآوری',
    watchers: '◉ دیده‌بان‌ها',
    watchlist: '▤ فهرست تماشا',
    date: '◔ تاریخ امروز',
    place: '◎ مکان‌یابی',
    speak: '♪ بخوان',
    apitap: '⌘ ApiTap',
    whois: '⌘ دامنه',
    userbotLogin: '⚿ ورود از داخل چت',
    installTools: '▣ نصب ابزارها',
  },
  // Xscape-style live status: one edited message, phases that grow as
  // the work advances ([+] finished, [>] current, spinner cycles).
  // Batch K port: Searching… while fetching live data, Thinking…
  // while reasoning — phases[i] maps to phaseKinds[i].
  phases: ['اتصال به هوش مصنوعی', 'خواندن زمینه', 'نوشتن جواب'],
  phaseKinds: ['thinking', 'searching', 'thinking'],
  phaseStatus: (phases, currentIdx, seconds) => {
    const spin = '◐◑◒◓'[seconds % 4];
    const kinds = UI_TEXT.phaseKinds || [];
    const kindWord = (i) => (kinds[i] === 'searching' ? 'Searching…' : 'Thinking…');
    const lines = ['✦ در حال پردازش...'];
    phases.forEach((ph, i) => {
      if (i < currentIdx) lines.push(`${ph} [+]`);
      else if (i === currentIdx) lines.push(`${ph} — ${kindWord(i)} ${spin} [>]`);
    });
    lines.push(`— ${seconds} ثانیه`);
    return lines.join('\n');
  },
  // Long-task progress panel: title + elapsed seconds + bar + current step
  progress: (title, pct, step, seconds) =>
    `${title} — ${seconds} ثانیه\n${progressBar(pct)}\n${step}`,
  done: 'انجام شد.',
  cancelled: 'لغو شد.',
  secretsDmOnly: 'کلیدها فقط در چت خصوصی پذیرفته می‌شوند.',
  // Immediate honest notice when a free lane is exhausted (Vega pattern):
  // name the problem AND the alternative, never a generic error.
  // v6.4: shown ONLY when a fallback lane was configured and tried and
  // still failed — TokenRouter is named because it was actually tried.
  quotaExhausted: 'سهمیه‌ی رایگان این کلید تمام شد. کلید دوم و TokenRouter هم امتحان شدن و جواب ندادن؛ بقیه‌ی مسیرهای جایگزین هم امتحان شدن و جواب ندادن؛ تا ریست سهمیه صبر کن یا یک کلید تازه از سیو مسیج سوما بده.',
  // v6.4: same quota failure, but NO fallback lane was configured at
  // all — say so plainly instead of pretending TokenRouter was tried.
  quotaExhaustedNoFallback: 'سهمیه‌ی رایگان این کلید تمام شد. کلید دوم هم امتحان شد و جواب نداد؛ مسیر جایگزین (TokenRouter) تنظیم نشده — کلیدش را در Codespaces secrets با نام TOKENROUTER_API_KEY بگذار. تا ریست سهمیه صبر کن یا یک کلید تازه از سیو مسیج سوما بده.',
  // v4 — specific AI failure reasons (self-healing): the user always
  // hears WHAT broke, never a bare generic error.
  aiServerError: (detail) => `سرور هوش مصنوعی جواب نداد (${detail}). هر دو مسیر — مدل قوی و مدل جایگزین، با هر دو کلید — امتحان شد و نشد. یه دقیقه دیگه دوباره بگو؛ اگر باز هم نشد، مشکل از سمت سروره، نه از تو.`,
  aiEmpty: 'هوش مصنوعی جواب خالی برگردوند — چیزی برای نشان دادن نیست. دوباره بگو.',
  aiNetworkError: 'به سرور هوش مصنوعی وصل نشدم (ارتباط برقرار نشد). اینترنت کداسپیس یا خود سرویس مشکل دارد؛ یه دقیقه دیگه دوباره بگو.',
  // Model picker: the models the bot can actually use on this endpoint.
  // v5: gemini-2.0-flash was REMOVED — it is not in Google's models list
  // at all (checked 2026-12-01). 3-flash-preview answers promptly in the
  // live probe while 3.5/3.6/3.7/3.8 are overloaded; the startup probe
  // decides the live primary, the picker only offers real model names.
  models: [
    { id: 'gemini-3.8-flash', label: 'Flash 3.8 (پیش‌فرض)' },
    { id: 'gemini-3.7-flash', label: 'Flash 3.7' },
    { id: 'gemini-3.6-flash', label: 'Flash 3.6' },
    { id: 'gemini-3.5-flash', label: 'Flash 3.5' },
    { id: 'gemini-3-flash-preview', label: 'Flash 3 پیش‌نمایش' },
    { id: 'gemini-3.5-flash-lite', label: 'Flash Lite (جایگزین آخر)' },
  ],
  newChatDone: 'گفت‌وگوی تازه شروع شد.',
  unknownCommand: (name) => `دستور /${name} رو نمی‌شناسم.`,
  keysInvalid: 'کلیدهای هوش مصنوعی معتبر نیستند. یک کلید تازه از سیو مسیج سوما بده تا جایگزین کنم.',
  keysMissing: 'هیچ کلید هوش مصنوعی تنظیم نشده. کلید را از سیو مسیج سوما بده تا تنظیمش کنم.',
  whoAmI: 'تو علیرضا هستی؛ مالک من.',
  whoAmIOther: 'تو یکی از کاربران مجاز من هستی.',
  whoAreYou: 'من مینی‌هرمس هستم؛ دستیار تلگرامی علیرضا.',
  groupClarify: 'بفرما، موضوع چیه؟',
  groupGrantOnly: (scopes) => `فقط دسترسی ${scopes} داری.`,
  groupGrantExpired: 'دسترسی‌ات در این گروه تمام شده.',
  fileTooBig: 'این فایل بیشتر از ۲۰ مگابایت است و تلگرام اجازه‌ی دانلود آن را به ربات نمی‌دهد.',
  // Welcome card (Vega shape, Mini-Hermes' REAL v3 capabilities only).
  // Collapsed by default; the toggle button edits the message in place.
  welcomeCollapsed: '✦ سلام، من مینی‌هرمس هستم\nدستیار هوشمندت در تلگرام؛ متن، ویس، عکس یا فایل بفرست.\n\n✦ امکانات ∨\n\n► از منوی زیر شروع کن یا همین حالا بنویس.',
  welcomeExpanded: '✦ سلام، من مینی‌هرمس هستم\nدستیار هوشمندت در تلگرام؛ متن، ویس، عکس یا فایل بفرست.\n\n✦ امکانات ∧\n• گفت‌وگو و مشاوره\n• ◉ جست‌وجوی زنده، ☁ آب‌وهوا، ◈ قیمت دلار، ✦ اخبار\n• ▣ مرورگر (باز کردن صفحه، اسکرین‌شات، کنترل مرحله‌به‌مرحله)\n• ⚿ ورود به سایت‌ها (نشست ذخیره می‌شود)\n• ⇄ ترجمه و ساخت زیرنویس (واقعی، با شمارش تغییرات)\n• ❏ سندها: ورد، اکسل، پاورپوینت، PDF — ساخت، ویرایش، جست‌وجو، تبدیل\n• ♪ صدا: برش، سرعت، میکس، جداسازی وکال\n• ▣ بازی‌سازی و توسعه‌ی سایت و بات تلگرام\n• ✦ پژوهش، ✚ پزشکی، ▣ سینما، ⚽ ورزش، ♪ رادیو، ♫ موسیقی\n• ► پخش گروهی در تماس گروهی (از راه یوزربات)\n• ◫ ساخت گیف از عکس و ویدیو\n• ▣ دستورهای سیستمی: دیسک، وضعیت، محدودیت‌ها\n• ◉ حافظه‌ی شخصی و گفت‌وگو\n• ⁂ ذخیره‌ی امن کلیدها (فقط چت خصوصی)\n\n► از منوی زیر شروع کن یا همین حالا بنویس.',
  // Submenu texts — every button maps to a real handler; nothing dead.
  submenuFactory: '✄ کارخانه تولید محتوا\nبا این‌ها کار می‌کنم:\n• ✎ زیرنویس: فایل زیرنویس بفرست تا ایرادهایش را بگیرم یا اصلاحش کنم.\n• ⇄ ترجمه: متن یا فایل را بفرست تا ترجمه‌اش کنم.\n• ◫ گیف: عکس یا ویدیو بفرست تا گیف بسازم.\n• ❏ تبدیل فایل: بگو به چه قالبی تبدیل شود.',
  submenuServices: '◈ سرویس‌های هوشمند\nدستورهای زنده‌ی ربات — همه با داده‌ی واقعی:',
  submenuTools: '▣ جعبه ابزار\nدیسک، وضعیت، محدودیت‌ها و ترمینال فقط-خواندنی:',
  submenuAddGroup: '⊕ افزودن به گروه\nبرای افزودن من به گروه: روی نام من بزن و «افزودن به گروه» را انتخاب کن.\nدر گروه فقط مالک (علیرضا) می‌تواند از من بخواهد؛ دسترسی دیگران را مالک با ریپلای می‌دهد.',
  submenuSupport: '☏ پشتیبانی\nمالک ربات علیرضاست؛ برای پشتیبانی به او پیام بده.',
  factorySubtitleHint: 'فایل زیرنویس را بفرست؛ بعد بگو «ایراداشو بگیر» یا «تصحیحش کن».',
  factoryTranslateHint: 'متن یا فایل را بفرست؛ بگو به چه زبانی ترجمه شود.',
  factoryGifHint: 'عکس یا ویدیو را بفرست (ویدیو حداکثر ۱۰ ثانیه)؛ متن روی گیف را هم بگو.',
  factoryConvertHint: 'فایل را بفرست؛ بعد بگو به چه قالبی تبدیل شود (مثلاً «به vtt تبدیل کن»).',
  terminalHint: '/run فقط دستورهای فقط-خواندنی را اجرا می‌کند: df -h ، du -sh ، ls ، node --version ، command -v ffmpeg/ffprobe/mediainfo',
  gifNeedMedia: 'برای ساخت گیف، عکس یا ویدیو را بفرست (ویدیو حداکثر ۱۰ ثانیه). متن روی گیف را هم بگو.',
  gifTrimmed: 'ویدیو بیشتر از ۱۰ ثانیه بود؛ ۱۰ ثانیه‌ی اول بریده شد.',
  gifNoTextTool: 'متن روی گیف گذاشته نشد (Pillow نصب نیست).',
  // v3 — honest failure strings (exact wording, used by the router).
  notInstalled: (tool) => `${tool} نصب نیست؛ این کار را نمی‌توانم بکنم. با setup-media-tools.sh نصبش کن.`,
  searchFailed: 'جست‌وجو جواب نداد؛ نمی‌توانم از خودم عدد یا خبری بسازم. یک دقیقه‌ی دیگر دوباره بگو.',
  browserNotInstalled: 'مرورگر نصب نیست؛ صفحه را نمی‌توانم باز کنم. با scripts/install-browser.sh نصبش کن.',
  challengeHandoff: 'سایت چالش امنیتی نشان می‌دهد و من نمی‌توانم رد شوم. اسکرین‌شات را بفرستادم؛ اگر کد یا تایید می‌خواهد، خودت انجام بده و نتیجه را بگو.',
  purchaseNeedsConfirm: 'خرید بدون تایید تو انجام نمی‌شود. مبلغ و سرویس را بگو تا تایید کنی.',
  abuseRefusal: 'برای اسپم یا سوءاستفاده حساب نمی‌سازم.',
  userbotNotLoggedIn: 'یوزربات وارد نشده. اول با /userbot وارد شو تا پخش ممکن شود.',
  streamFallbackFile: 'پخش ویدیو در تماس گروهی در دسترس نیست؛ فایل را به گروه می‌فرستم.',
  medicalDisclaimer: 'این اطلاعات عمومی است، نه تشخیص و نه نسخه؛ برای تصمیم درمانی با پزشک یا داروساز مشورت کن.',
  // Submenu texts for the v3 sections — every button maps to a real handler.
  submenuLive: '◉ جست‌وجوی زنده\nقیمت، آب‌وهوا، خبر و هر چیز به‌روز — از منبع زنده، با ذکر منبع و زمان:\n• بنویس «دلار چنده؟» یا «آب‌وهوای تهران»\n• بنویس «اخبار امروز» یا هر سوالی که جوابش به‌روز است',
  submenuBrowser: '▣ مرورگر\nصفحه را باز می‌کنم، متنش را می‌خوانم و اسکرین‌شات می‌گیرم. تو مرحله‌به‌مرحله کنترل می‌کنی:\n• بنویس «باز کن <آدرس>»\n• بعد از هر مرحله «ادامه بده» یا «توقف» را بزن، یا دستور بده («کلیک کن»، «پر کن»)\n\nتلگرام مرورگر تعاملی واقعی ندارد؛ اسکرین‌شات + کنترل مرحله‌ای، معادل واقعی آن در چت است.',
  submenuAccounts: '⚿ حساب‌ها و ورود\nبا مرورگر وارد سایت می‌شوم و نشست را ذخیره می‌کنم تا دفعه‌ی بعد دوباره وارد نشوم:\n• بنویس «وارد شو <آدرس>» — نام کاربری و رمز را همان لحظه در چت می‌دهی (ذخیره نمی‌شود، در چت برنمی‌گردد)\n• اگر سایت کد پیامک/ایمیل، کپچا یا کارت خواست، می‌ایستم و اسکرین‌شات را می‌فرستم؛ کد را خودت می‌دهی\n• خرید و کلید پولی فقط با تایید صریح تو',
  submenuFiles: '❏ فایل و رسانه\nفایل بفرست تا کار واقعی انجام شود (هر خروجی اول روی دیسک تایید می‌شود):\n• ✎ زیرنویس: اصلاح با شمارش تغییرات\n• ❏ سند: ورد، اکسل، پاورپوینت، PDF — ساخت، ویرایش، جست‌وجو، تبدیل\n• ♪ صدا: برش، سرعت، میکس، جداسازی وکال\n• ◫ گیف از عکس و ویدیو',
  submenuKnowledge: '✦ دانش\nاز منبع‌های آزاد و واقعی، با ذکر منبع:\n• ✦ پژوهش: مقاله و کتاب (OpenAlex، arXiv، PubMed، DOAJ)\n• ✚ پزشکی: دارو و بیماری (openFDA، MedlinePlus) — فقط اطلاعات عمومی\n• ▣ سینما: فیلم و سریال (TMDB)\n• ⚽ ورزش: نتیجه‌ی زنده و جدول (FotMob، SofaScore، ESPN)\n• ♪ رادیو و تلویزیون: همه‌ی کشورها\n• ♫ موسیقی: اطلاعات و پیش‌نمایش ۳۰ ثانیه‌ای',
  submenuGamedev: '▣ بازی و توسعه\n• بازی HTML5 می‌سازم (دو‌بعدی و سه‌بعدی) و قبل از تحویل با node --check و مرورگر تستش می‌کنم\n• سایت کامل می‌سازم (تک‌فایل یا چندفایل) و تستش می‌کنم\n• بات تلگرام می‌سازم (اسکافلد واقعی + راهنمای BotFather)\n• بازی وب روی هر گوشی و کامپیوتری اجرا می‌شود؛ نسخه‌ی بومی (APK یا باینری) نمی‌سازم',
  submenuStream: '► پخش گروهی\nدو راه برای پخش هست:\n• پخش زنده (RTMP) — بدون یوزربات: لینک فایل (mkv/mp4/webm) + کلید rtmps پخش زنده‌ی تلگرام را بفرست (در دایرکت یا گروه)؛ لینک و کلید را جدا جدا هم بفرستی ترکیبشان می‌کنم\n• تماس گروهی (یوزربات): بنویس «پخش کن <فایل>» در گروه — فقط وقتی یوزربات وارد شده و کداسپیس روشن است؛ کیفیت با ۲ هسته و پهنای باند محدود است\n• کنترل: توقف موقت، ادامه، توقف، صف',
  submenuSystem: '▤ سیستم\nوضعیت واقعی ربات و کداسپیس:',
  submenuChat: '✦ چت و سوال\nهر سوالی بپرس؛ اگر جوابش به‌روز است یا نمی‌دانم، اول از ابزار زنده می‌گیرم و منبع و زمان را می‌گویم.',
  browserAskUrl: 'آدرس صفحه را بفرست؛ مثلاً «باز کن https://example.com».',
  // v4 — buttons that ask first: weather asks the city, currency asks
  // the currency. No fixed default is ever silently served.
  weatherAskCity: 'اسم شهر رو بگو؛ مثلاً «کرج» یا «تهران». هر شهر یا روستای دنیا رو می‌فهمم.',
  currencyAsk: 'کدوم ارز؟ کد ارز رو بگو (مثلاً USD یا EUR) یا اسمش رو به فارسی (مثلاً دلار، یورو، پوند).',
  // v4 — in-chat userbot login prompts. The phone/code/password are
  // never stored anywhere; they pass through RAM only.
  userbotAskPhone: 'شماره موبایل حسابی که می‌خوای یوزربات باهاش وارد شه رو بفرست؛ مثلاً +989123456789. شماره فقط برای همین ورود استفاده می‌شه و هیچ‌جا ذخیره نمی‌شه.',
  userbotAskCode: 'کد پیامکی تلگرام رو بفرست. کد فقط برای همین ورود استفاده می‌شه و بعد از استفاده پاک می‌شه.',
  userbotAskPassword: 'این حساب تایید دومرحله‌ای داره؛ رمز دومرحله‌ای رو بفرست.',
  userbotLoginDone: 'ورود یوزربات انجام شد — پخش گروهی فعال است.',
  loginAskUrl: 'آدرس صفحه‌ی ورود را بفرست؛ مثلاً «وارد شو https://example.com/login».',
  loginAskUser: 'نام کاربری (یا ایمیل) را بفرست.',
  loginAskPass: 'رمز را بفرست. (رمز ذخیره نمی‌شود و در چت برنمی‌گردد.)',
  loginAskCode: 'کد تایید را بفرست (پیامک/ایمیل).',
  streamAskFile: 'فایل یا نام فایل را بفرست تا در تماس گروهی پخشش کنم.',
  docAskWhat: 'چه سندی بسازم؟ مثلاً «ورد بساز با عنوان گزارش و سه خط».',
  audioAskWhat: 'چه کاری با صدا بکنم؟ مثلاً «برش ۱۰ تا ۲۰ ثانیه» یا «سرعت ۱.۵ برابر».',
  gameAskWhat: 'چه بازی‌ای بسازم؟ ژانر را بگو: پلتفرمر، مسابقه، پازل، تیراندازی، دونده، شبیه‌سازی (دو‌بعدی یا سه‌بعدی).',
  siteAskWhat: 'چه سایتی بسازم؟ مثلاً «سایت معرفی» یا «وبلاگ».',
  botAskWhat: 'نام بات را بگو تا اسکافلدش را بسازم.',
  // Auto next-step buttons (2–3, contextual, all wired). Per-task map;
  // chat answers get the quick-action row instead.
  nextSteps: {
    disk: [['▤ دوباره چک کن', 'cmd:disk'], ['◉ حافظه', 'cmd:memory'], ['⊘ محدودیت‌ها', 'cmd:limits'], ['✕ بستن', 'dismiss']],
    status: [['▤ دیسک', 'cmd:disk'], ['◉ حافظه', 'cmd:memory'], ['↻ اسکن', 'cmd:scan'], ['✕ بستن', 'dismiss']],
    memory: [['§ راهنما', 'cmd:help'], ['◇ مدل', 'cmd:model'], ['✕ بستن', 'dismiss']],
    limits: [['▤ دیسک', 'cmd:disk'], ['● وضعیت', 'cmd:status'], ['✕ بستن', 'dismiss']],
    help: [['◇ مدل', 'cmd:model'], ['► گفت‌وگوی تازه', 'cmd:new'], ['✕ بستن', 'dismiss']],
    scan: [['↻ دوباره اسکن کن', 'cmd:scan'], ['▤ دیسک', 'cmd:disk'], ['✕ بستن', 'dismiss']],
    fileSrt: [['✎ تصحیح خودکار', 'file:fix'], ['↻ همگام‌سازی', 'file:sync'], ['✕ بستن', 'dismiss']],
    fileImage: [['◫ تبدیل به گیف', 'file:gif'], ['✕ بستن', 'dismiss']],
    fileGeneric: [['✕ بستن', 'dismiss']],
  },
};

// v6.1 contextual keyboard for CHAT answers (buttons.js policy): only
// the actions relevant to THIS answer — summarise for long text,
// translate for foreign-language content, ideas when one was asked
// for, the تایید/لغو pair ONLY on a proposal. No reply_markup at all
// when nothing is relevant (no fixed grid, no ✕ بستن on answers).
// proposalId set -> the تایید/لغو pair only.
function contextualKeyboard({ text, userText, proposalId } = {}) {
  const items = buttons.contextualItems({ text, userText, proposalId });
  if (!items.length) return undefined;
  const rows = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2).map(([label, cb]) => btn(label, cb)));
  }
  const kb = { inline_keyboard: rows };
  // v6.4: a proposal message (تایید/لغو) IS a view — it gets a Back row
  // so the user can walk away from the card to the previous view. Plain
  // chat answers (summarise/translate/ideas attachments) are NOT views
  // and keep no navigation buttons, per the v6.1 contextual rule.
  return proposalId ? nav.ensureBack(kb) : kb;
}

// Auto next-step keyboard for a task kind: max 2 rows, dismiss included.
// Buttons carry their Bot API 9.4 style via btn().
// v6.4: every next-steps view is a non-root view — it carries ↩ برگشت
// right before ✕ بستن, so Close can never strand the user again.
function nextStepsKeyboard(kind) {
  const items = UI_TEXT.nextSteps[kind] || UI_TEXT.nextSteps.fileGeneric;
  const rows = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2).map(([text, cb]) => btn(text, cb)));
  }
  return nav.ensureBackAndClose({ inline_keyboard: rows });
}

// v6.4: /cleanup list keyboard — one delete button per listed item,
// a «حذف همه» row, then Back + Close (ensureBackAndClose). The button
// label is plain text (symbols rule — no delete glyph in SYMBOLS.md).
// A name whose `cleanup:del:<name>` callback would pass Telegram's
// 64-byte callback_data cap gets NO individual button — it is still
// deletable through «حذف همه», and the cap is asserted by the suite.
function cleanupListKeyboard(items) {
  const rows = [];
  for (const it of (Array.isArray(items) ? items : []).slice(0, 50)) {
    const name = it && typeof it.name === 'string' ? it.name : '';
    if (!name) continue;
    const cb = `cleanup:del:${name}`;
    if (Buffer.byteLength(cb, 'utf8') > 64) continue;
    const shown = name.length > 40 ? `…${name.slice(-39)}` : name;
    rows.push([btn(`حذف ${shown}`, cb)]);
  }
  rows.push([btn('حذف همه', 'cleanup:all')]);
  return nav.ensureBackAndClose({ inline_keyboard: rows });
}

// ---------------------------------------------------------------------------
// Limits that are facts, not guesses (GitHub Free Codespaces)
// ---------------------------------------------------------------------------
const QUOTA = {
  coreHoursPerMonth: 120,
  hoursPerDay2Core: 2,
  idleStopMinutesDefault: 30,
  idleStopMinutesMax: 240,
  diskGB: 32,
  ramGB: 8,
};

// ---------------------------------------------------------------------------
// Skills index (reference only — never executed)
// ---------------------------------------------------------------------------
function loadSkillsIndex() {
  const dir = path.join(__dirname, 'skills');
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md');
  } catch {
    files = [];
  }
  const list = files.map((f) => {
    try {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      const m = text.match(/name:\s*(.+)/);
      const d = text.match(/description:\s*(.+)/);
      return {
        file: f,
        name: (m && m[1].trim()) || f.replace(/\.md$/, ''),
        description: (d && d[1].trim()) || '',
      };
    } catch {
      return { file: f, name: f.replace(/\.md$/, ''), description: '' };
    }
  });
  return { count: list.length, list };
}
const SKILLS = loadSkillsIndex();

// ---------------------------------------------------------------------------
// Tool presence, checked once at startup (honest: present / missing)
// ---------------------------------------------------------------------------
function checkTools() {
  const out = {};
  for (const name of ['ffmpeg', 'ffprobe', 'mediainfo', 'pdftotext', 'convert', 'gifsicle', 'python3', 'sox', 'soffice', 'yt-dlp', 'espeak-ng', 'whois', 'node', 'exiftool', 'jq']) {
    try {
      const r = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8', timeout: 3000 });
      out[name] = !!(r.stdout && r.stdout.trim());
    } catch {
      out[name] = false;
    }
  }
  // Python doc libraries + Demucs + OpenCV (import checks, cheap).
  for (const mod of ['docx', 'openpyxl', 'pptx', 'pypdf', 'demucs', 'cv2']) {
    try {
      const r = spawnSync('python3', ['-c', `import ${mod}`], { encoding: 'utf8', timeout: 10000 });
      out[`py:${mod}`] = r.status === 0;
    } catch {
      out[`py:${mod}`] = false;
    }
  }
  // Playwright (headless browser) — resolve the package, do not launch.
  out.playwright = !!browse.loadPlaywright();
  out.browserShell = browse.isBrowserAvailable().available;
  // v4 (Altare parity): Pillow + Raqm shaping, needed for Persian PNGs.
  try {
    const r = spawnSync('python3', ['-c', 'from PIL import features; import sys; sys.exit(0 if features.check("raqm") else 1)'], { encoding: 'utf8', timeout: 10000 });
    out['py:pillow-raqm'] = r.status === 0;
  } catch { out['py:pillow-raqm'] = false; }
  return out;
}
const TOOLS = checkTools();

// ---------------------------------------------------------------------------
// Disk / system facts (real data only)
// ---------------------------------------------------------------------------
function fmtGB(bytes) {
  return (bytes / 1073741824).toFixed(1) + ' GB';
}

function diskInfo() {
  try {
    const s = fs.statfsSync('/');
    const total = s.blocks * s.bsize;
    const free = s.bfree * s.bsize;
    return { ok: true, total, free, used: total - free };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function dirSizeBytes(dir, budgetBytes) {
  let total = 0;
  const walk = (d) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (total > budgetBytes) return;
      const p = path.join(d, e.name);
      try {
        if (e.isDirectory()) walk(p);
        else if (e.isFile()) total += fs.statSync(p).size;
      } catch { /* ignore unreadable entries */ }
    }
  };
  walk(dir);
  return total;
}

function fileSizeKB(file) {
  try { return (fs.statSync(file).size / 1024).toFixed(1) + ' KB'; } catch { return 'نیست'; }
}

function liveFactsText() {
  const d = diskInfo();
  const diskLine = d.ok
    ? `دیسک آزاد: ${fmtGB(d.free)} از ${fmtGB(d.total)}`
    : 'دیسک: خوانده نشد';
  const toolsLine = Object.entries(TOOLS)
    .filter(([, v]) => v)
    .map(([k]) => k)
    .join('، ');
  const missingLine = Object.entries(TOOLS)
    .filter(([, v]) => !v)
    .map(([k]) => k)
    .join('، ');
  const q = quota.snapshot();
  const browserLine = TOOLS.browserShell ? 'مرورگر: نصب است' : 'مرورگر: نصب نیست';
  return [
    'وضعیت زنده‌ی ربات (اعداد واقعی، همین لحظه):',
    `${diskLine}؛ رم آزاد: ${(os.freemem() / 1073741824).toFixed(1)} GB از ${(os.totalmem() / 1073741824).toFixed(1)} GB؛`,
    `روشن از ${Math.floor(process.uptime() / 60)} دقیقه پیش؛ مهارت‌ها: ${SKILLS.count} فایل (${skillsMod.listSkills().wired} تا وصل و قابل‌اجرا — /skills)؛`,
    `ابزارهای واقعی: جست‌وجوی زنده، آب‌وهوا، قیمت دلار، مرورگر، سندها (ورد/اکسل/پاورپوینت/PDF)، صدا، بازی‌سازی، توسعه، پژوهش، پزشکی، سینما، ورزش، رادیو، موسیقی، پخش گروهی؛`,
    `ابزارهای نصب‌شده: ${toolsLine || 'هیچ'}؛`,
    missingLine ? `ابزارهای نصب‌نشده: ${missingLine}؛` : '',
    `${browserLine}؛ مدل: ${GEMINI_MODEL} (جایگزین: ${GEMINI_FALLBACK_MODEL})؛`,
    `سهمیه‌ی Codespaces: ${QUOTA.coreHoursPerMonth} core-hour در ماه، حدود ${QUOTA.hoursPerDay2Core} ساعت در روز روی ۲ هسته، توقف خودکار پس از ${QUOTA.idleStopMinutesDefault} دقیقه بیکاری.`,
    `سهمیه (زمان روشن بودن ربات): امروز ${quota.fmtDuration(q.dayRemaining)} مانده، این ماه ${quota.fmtDuration(q.monthRemaining)} مانده.`,
    'اگر ابزاری نصب نیست، بگو نصب نیست و وانمود نکن کار انجام شده.',
  ].filter(Boolean).join(' ');
}

function matchSkills(text) {
  const hits = [];
  const add = (pred) => {
    for (const s of SKILLS.list) {
      if (pred(s) && !hits.includes(s.name)) hits.push(s.name);
    }
  };
  if (text.includes('زیرنویس')) add((s) => s.name.includes('subtitle') || s.description.includes('subtitle'));
  if (text.includes('ترجمه')) add((s) => s.name.includes('translation') || s.name.includes('subtitle'));
  if (text.includes('فیلم')) add((s) => s.name.startsWith('film'));
  if (text.includes('عکس') || text.includes('تصویر')) add((s) => s.name.includes('photo') || s.name.includes('image') || s.name.includes('persian-text'));
  if (text.includes('موزیک') || text.includes('آهنگ') || text.includes('موسیقی')) add((s) => s.name.includes('music') || s.name.includes('audio') || s.name.includes('song'));
  if (text.includes('تلگرام')) add((s) => s.name.includes('telegram'));
  return hits.slice(0, 6);
}

// ---------------------------------------------------------------------------
// Persistent memory: memory.local.json, capped at 2 MB, gitignored.
// Only per-user facts the user taught + short summaries of old turns.
// Never secrets, never pushed.
// v6.3 rolling summarisation: when the cap forces a trim, the dropped
// summary line / fact is NOT just deleted — a short form of it is
// appended to summaries['__rolled__'] (max 200 lines), so old memory
// degrades into a compact summary instead of vanishing.
// ---------------------------------------------------------------------------
const MEMORY_FILE = process.env.MEMORY_FILE_PATH || path.join(__dirname, 'memory.local.json');
const MEMORY_CAP_BYTES = Number(process.env.MEMORY_CAP_BYTES) || 2 * 1024 * 1024;
const MEMORY_CAP_LABEL = `${(MEMORY_CAP_BYTES / 1048576).toFixed(0)} MB`;

let persistentMemory = { version: 1, facts: {}, summaries: {}, settings: {}, grants: {} };

function loadPersistentMemory() {
  try {
    if (fs.existsSync(MEMORY_FILE)) {
      const j = JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf8'));
      if (j && typeof j === 'object') {
        persistentMemory = {
          version: 1,
          facts: (j.facts && typeof j.facts === 'object') ? j.facts : {},
          summaries: (j.summaries && typeof j.summaries === 'object') ? j.summaries : {},
          settings: (j.settings && typeof j.settings === 'object') ? j.settings : {},
          grants: (j.grants && typeof j.grants === 'object') ? j.grants : {},
        };
      }
    }
  } catch (err) {
    console.log('[mini-hermes] memory load failed, starting empty:', err.message);
  }
}

function rollupSummary(text) {
  if (!Array.isArray(persistentMemory.summaries['__rolled__'])) persistentMemory.summaries['__rolled__'] = [];
  const arr = persistentMemory.summaries['__rolled__'];
  arr.push(String(text).slice(0, 200));
  if (arr.length > 200) arr.shift();
}

function savePersistentMemory() {
  try {
    let json = JSON.stringify(persistentMemory);
    let prevLen = Buffer.byteLength(json);
    // Cap: drop oldest summaries first, then oldest facts — but roll
    // each dropped line into summaries['__rolled__'] first, so the
    // fact/summary survives as a one-line summary (never re-rolled
    // from the rollup itself, and the rollup is trimmed last).
    while (Buffer.byteLength(json) > MEMORY_CAP_BYTES) {
      const sKeys = Object.keys(persistentMemory.summaries).filter((k) => k !== '__rolled__');
      if (sKeys.length) {
        const k = sKeys[0];
        const arr = persistentMemory.summaries[k];
        if (Array.isArray(arr) && arr.length > 1) {
          rollupSummary(arr.shift());
        } else {
          if (Array.isArray(arr)) arr.forEach((line) => rollupSummary(line));
          delete persistentMemory.summaries[k];
        }
      } else {
        const fKeys = Object.keys(persistentMemory.facts);
        if (!fKeys.length) {
          const rolled = persistentMemory.summaries['__rolled__'];
          if (Array.isArray(rolled) && rolled.length > 1) rolled.shift();
          else break;
        } else {
          const uk = fKeys[0];
          const keys = Object.keys(persistentMemory.facts[uk] || {});
          if (keys.length) {
            const fk = keys[0];
            rollupSummary(`${uk}/${fk}: ${String(persistentMemory.facts[uk][fk]).slice(0, 120)}`);
            delete persistentMemory.facts[uk][fk];
            if (!Object.keys(persistentMemory.facts[uk]).length) delete persistentMemory.facts[uk];
          } else {
            delete persistentMemory.facts[uk];
          }
        }
      }
      json = JSON.stringify(persistentMemory);
      // Moving a short line between arrays barely shrinks the file:
      // if this trim did not shrink it, drop from the rollup itself;
      // if even that does not shrink it, stop instead of spinning.
      const newLen = Buffer.byteLength(json);
      if (newLen >= prevLen) {
        const rolled = persistentMemory.summaries['__rolled__'];
        if (Array.isArray(rolled) && rolled.length) { rolled.shift(); json = JSON.stringify(persistentMemory); }
        if (Buffer.byteLength(json) >= prevLen) break;
      }
      prevLen = Buffer.byteLength(json);
    }
    fs.writeFileSync(MEMORY_FILE, json);
  } catch (err) {
    console.log('[mini-hermes] memory save failed:', err.message);
  }
}

// Per-user model choice, persisted in the memory file.
function userModel(userId) {
  const m = persistentMemory.settings[userId] && persistentMemory.settings[userId].model;
  return (typeof m === 'string' && m) ? m : GEMINI_MODEL;
}

function setUserModel(userId, model) {
  if (!persistentMemory.settings[userId]) persistentMemory.settings[userId] = {};
  persistentMemory.settings[userId].model = model;
  savePersistentMemory();
}

function modelLabel(id) {
  const found = UI_TEXT.models.find((m) => m.id === id);
  if (found) return found.label;
  return id === GEMINI_MODEL ? `${GEMINI_MODEL} (پیش‌فرض)` : id;
}

// Clear one user's whole conversation context (RAM turns + summaries).
function clearUserContext(userId) {
  for (const key of [...contexts.keys()]) {
    if (key.endsWith(`:${userId}`)) contexts.delete(key);
  }
  for (const key of [...Object.keys(persistentMemory.summaries)]) {
    if (key.endsWith(`:${userId}`)) delete persistentMemory.summaries[key];
  }
  savePersistentMemory();
}

function memoryFileSize() {
  try { return fs.statSync(MEMORY_FILE).size; } catch { return 0; }
}

loadPersistentMemory();

// ---------------------------------------------------------------------------
// Secrets store (user order 2026-12-01 02:02; module since v6.5).
// The bot ACCEPTS secrets the owner sends and GIVES a named one back —
// ONLY in a private chat, ONLY to an allowlisted user, ONLY the one
// secret they named. It never objects or lectures when he sends one.
// - Stored in secrets.local.json, chmod 600, gitignored, never committed.
// - NEVER in the conversation memory file, NEVER in logs, NEVER echoed
//   in a confirmation (label only). NEVER listed in full, NEVER sent
//   to a group, NEVER sent to a non-allowlisted user (ignored silently).
// - Residual risk (see README): a secret sent in Telegram stays in
//   that chat's history — Soma's Saved Messages stays the safest route.
// - The store itself lives in dm-credentials.js (the ONE shared intake:
//   parse, durable store, gated propose/confirm, guided /addkey). This
//   file only routes Telegram messages to it. APPROVAL GATE (user order
//   2026-12-02 00:20): pasting a credential only PROPOSES the store —
//   handleSecretMessage below creates the تایید/لغو card; the value is
//   written only on his tap (confirmStore), never on paste.
// ---------------------------------------------------------------------------

// Handle one secret message. Returns true when handled (caller stops).
// Never writes the secret value to memory, history or logs — label only.
async function handleSecretMessage(msg, parsed) {
  const chatId = msg.chat.id;
  const isPrivate = msg.chat && msg.chat.type === 'private';
  if (!isPrivate) {
    // Groups: never accept or handle secrets — plain reply, no storage.
    await tg('sendMessage', { chat_id: chatId, text: UI_TEXT.secretsDmOnly, reply_to_message_id: msg.message_id });
    return true;
  }
  if (parsed.kind === 'store') {
    // Approval gate (2026-12-02 00:20): pasting only PROPOSES the
    // store. The value sits in the transient hold (5 min, one read)
    // and is written durably only when he taps تایید on the card
    // (confirm branch, kind 'secret-store'). Label only, always.
    const prop = dmCredentials.proposeStore({
      userId: msg.from.id, label: parsed.label, value: parsed.value,
      kind: undefined, isPrivate: true, isAllowed: true,
    });
    if (!prop.ok) {
      await tg('sendMessage', { chat_id: chatId, text: prop.error || 'نشد.', reply_to_message_id: msg.message_id });
      return true;
    }
    await createConfirm(msg, 'secret-store', prop.label, { label: prop.label });
    return true;
  }
  const got = dmCredentials.getSecret(parsed.label);
  if (!got.ok) {
    await tg('sendMessage', {
      chat_id: chatId,
      text: `کلیدی با نام ${parsed.label} ذخیره نشده.`,
      reply_to_message_id: msg.message_id,
    });
    return true;
  }
  await tg('sendMessage', {
    chat_id: chatId,
    text: `کلید ${parsed.label}:\n${got.value}`,
    reply_to_message_id: msg.message_id,
  });
  return true;
}

// ---------------------------------------------------------------------------
// Telegram API
// ---------------------------------------------------------------------------

async function tg(method, body) {
  if (!BOT_TOKEN) throw new Error('TELEGRAM_BOT_TOKEN is not set');
  const res = await fetch(`${TELEGRAM_API_BASE}/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(`Telegram ${method} failed: ${res.status} ${data.description || ''}`);
  }
  return data.result;
}

// Learn our own id/username once at startup (only when not given via env),
// so reply-to-bot detection works without any extra config.
async function initIdentity() {
  if (!BOT_TOKEN) {
    console.log('[mini-hermes] no TELEGRAM_BOT_TOKEN; Telegram calls disabled');
    return;
  }
  if (BOT_ID && BOT_USERNAME) return;
  try {
    const me = await tg('getMe', {});
    if (!BOT_ID) BOT_ID = me.id;
    if (!BOT_USERNAME) BOT_USERNAME = (me.username || '').toLowerCase();
    console.log(`[mini-hermes] bot identity: @${BOT_USERNAME} (${BOT_ID})`);
  } catch (err) {
    console.log('[mini-hermes] getMe failed, reply-to-bot detection may be limited:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Trigger rules: private chats AND groups (like the main Hermes).
// Only the ALLOWED_USERS ids may trigger the bot — everyone else is ignored.
// Private chat: respond to every text message — it is addressed to the bot.
// Group/supergroup: respond ONLY when the message mentions the bot OR
// replies to one of the bot's own messages. Everything else is ignored.
// ---------------------------------------------------------------------------

function extractText(msg) {
  return (msg.text || msg.caption || '').trim();
}

function isGroupChat(chat) {
  return chat && (chat.type === 'group' || chat.type === 'supergroup');
}

function isMentioned(text) {
  if (!text) return false;
  if (BOT_USERNAME) return text.toLowerCase().includes('@' + BOT_USERNAME);
  return /@[\w_]{2,}/.test(text); // fallback when no username is configured
}

function isReplyToBot(msg) {
  const r = msg.reply_to_message;
  if (!r) return false;
  // Inline-mode continuation: the sent article carries a [minihermes]
  // marker; a reply to it continues the conversation.
  if (r.text && r.text.includes('[minihermes]')) return true;
  if (!r.from) return false;
  if (BOT_ID) return r.from.id === BOT_ID;
  if (BOT_USERNAME) return (r.from.username || '').toLowerCase() === BOT_USERNAME;
  return r.from.is_bot === true;
}

// Group context: last few group messages per chat, so a summoned answer
// can read the topic first. Text only, never secrets.
const groupContext = new Map(); // chatId -> [{ user, text }]
function recordGroupMessage(chatId, userName, text) {
  if (!text) return;
  const arr = groupContext.get(chatId) || [];
  arr.push({ user: userName || '؟', text: text.slice(0, 200) });
  while (arr.length > 6) arr.shift();
  groupContext.set(chatId, arr);
}

// Bot name calls in groups: standalone tokens only — never substrings
// inside other words ("مینیمال" does not trigger).
const NAME_CALL_RE = /(^|[\s.,!؟:;()«»"'\u200C])(هرمس|مینی هرمس|مینی‌هرمس|مینی)(?![\p{L}\p{N}_])/u;
function isNameCall(text) {
  return NAME_CALL_RE.test(text || '');
}
function stripNameCall(text) {
  return (text || '').replace(NAME_CALL_RE, '$1').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Group access: owner-only by default; limited owner-given grants.
// Stored in the persistent memory file: grants["<chatId>:<userId>"] =
// { scopes: [...], until: <ms epoch> }.
// Grantable scopes: translate, subtitle, download, chat.
// NEVER grantable: secrets, secret, settings, userbot, terminal/run,
// disk, status, memory, admin, grants themselves.
// ---------------------------------------------------------------------------
const GRANTABLE_SCOPES = {
  'ترجمه': 'translate',
  'زیرنویس': 'subtitle',
  'دانلود': 'download',
  'چت': 'chat',
  'گفت‌وگو': 'chat',
};
const NEVER_GRANTABLE_WORDS = ['کلید', 'سیکرت', 'secret', 'ترمینال', 'دیسک', 'وضعیت', 'حافظه', 'تنظیمات', 'یوزربات', 'ادمین'];
const SCOPE_LABELS = { translate: 'ترجمه', subtitle: 'زیرنویس', download: 'دانلود', chat: 'چت' };

function grantKey(chatId, userId) { return `${chatId}:${userId}`; }
function getGrant(chatId, userId) {
  const g = (persistentMemory.grants || {})[grantKey(chatId, userId)];
  if (!g) return null;
  if (g.until && g.until <= Date.now()) {
    delete persistentMemory.grants[grantKey(chatId, userId)];
    savePersistentMemory();
    return { expired: true };
  }
  return g;
}

// Duration from the owner's words: "یک ساعت", "دو روز", "۳۰ ثانیه".
// Default 24 hours.
const FA_DIGITS = { '۰': 0, '۱': 1, '۲': 2, '۳': 3, '۴': 4, '۵': 5, '۶': 6, '۷': 7, '۸': 8, '۹': 9 };
const FA_NUMBERS = { 'یک': 1, 'دو': 2, 'سه': 3, 'چهار': 4, 'پنج': 5, 'شش': 6, 'هفت': 7, 'هشت': 8, 'نه': 9, 'ده': 10 };
function parseDurationMs(text) {
  const t = (text || '').replace(/[۰-۹]/g, (d) => FA_DIGITS[d]);
  const m = t.match(/(یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|\d+)\s*(ثانیه|دقیقه|ساعت|روز|هفته)/);
  if (!m) return 24 * 60 * 60 * 1000;
  const n = FA_NUMBERS[m[1]] !== undefined ? FA_NUMBERS[m[1]] : Number(m[1]);
  const unit = { 'ثانیه': 1000, 'دقیقه': 60000, 'ساعت': 3600000, 'روز': 86400000, 'هفته': 604800000 }[m[2]];
  return n * unit;
}

function parseGrantScopes(text) {
  const found = [];
  for (const [word, scope] of Object.entries(GRANTABLE_SCOPES)) {
    if (text.includes(word) && !found.includes(scope)) found.push(scope);
  }
  return found;
}

// Which scope does a group request need? Commands map to their scope;
// anything else is chat unless a task keyword names it.
function requestScope(text, cmdName, hasFile) {
  if (cmdName) {
    if (['secrets', 'secret'].includes(cmdName)) return 'secrets';
    if (['run'].includes(cmdName)) return 'terminal';
    if (['disk', 'status', 'limits', 'scan'].includes(cmdName)) return 'status';
    if (['memory', 'clear-memory'].includes(cmdName)) return 'memory';
    if (['model', 'new'].includes(cmdName)) return 'settings';
    if (['access'].includes(cmdName)) return 'grants';
    if (['gif'].includes(cmdName)) return 'download';
    return 'chat';
  }
  if (hasFile) return 'subtitle';
  if (/ترجمه/.test(text)) return 'translate';
  if (/زیرنویس/.test(text)) return 'subtitle';
  if (/دانلود/.test(text)) return 'download';
  if (/گیف/.test(text)) return 'download';
  return 'chat';
}

function shouldRespond(update) {
  const msg = update.message;
  if (!msg) return null;
  if (msg.from && msg.from.is_bot) return null; // never answer other bots
  if (msg.from && !ALLOWED_USERS.has(msg.from.id)) return null; // allowlist only
  // Group context is recorded for every group text, summoned or not,
  // so a later summon can read the topic.
  if (isGroupChat(msg.chat) && msg.text) {
    recordGroupMessage(msg.chat.id, msg.from?.first_name, msg.text);
  }
  const text = extractText(msg);
  const hasFile = !!(msg.photo || msg.document || msg.video || msg.audio || msg.voice);
  if (msg.chat && msg.chat.type === 'private') {
    if (!text && !hasFile) return null;
    return { msg, text, isFile: hasFile, isOwner: msg.from.id === OWNER_ID, granted: null };
  }
  if (!isGroupChat(msg.chat)) return null;
  // Groups: owner-only by default; granted users only for their scopes.
  // Anyone else gets complete silence — no answer, no explanation.
  const isOwner = msg.from.id === OWNER_ID;
  let granted = null;
  if (!isOwner) {
    const g = getGrant(msg.chat.id, msg.from.id);
    if (!g) return null;
    if (g.expired) return { msg, text, isFile: hasFile, isOwner: false, granted: 'expired' };
    granted = g.scopes;
  }
  // Summoned only: @mention, reply to the bot (or to an inline message
  // carrying the [minihermes] marker), or the bot's name as a token.
  // Plus: the owner replying to someone's message with a grant/revoke
  // phrase — that reply IS the summon for the access command.
  const summoned = isMentioned(text) || isReplyToBot(msg) || isNameCall(text)
    || (isOwner && msg.reply_to_message && /دسترسی بده|دسترسی رو بگیر|لغو دسترسی/.test(text));
  if (!summoned) return null;
  if (!text && !hasFile) return null;
  return { msg, text, isFile: hasFile, isOwner, granted };
}

function stripMention(text) {
  let t = text;
  if (BOT_USERNAME) {
    t = t.replace(new RegExp('@' + BOT_USERNAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '');
  } else {
    t = t.replace(/@[\w_]{2,}/g, '');
  }
  return t.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Memory: 30 turns in RAM per speaker (was 3), plus the persistent file.
// Speakers' threads are never mixed.
// ---------------------------------------------------------------------------

// Per-user working file (DM): the last file received; the next message
// with a file-task keyword applies to it — no reply needed in DM.
// Groups always need a reply/mention. Cleared by /new or a new file.
const lastFile = new Map(); // userId -> { path, name, kind, mime, size, chatId, receivedAt }
const lastGame = new Map(); // v6.1: userId -> { path, name, title, prompt, genre, chatId, updatedAt } — the last game file sent (stable copy in /tmp); used by "فایلشو بفرست" + the edit loop. In-memory only, like lastFile; cleared by /new.
const lastMovieSearch = new Map(); // v6.1: `${chatId}:${userId}` -> { query, results, at } — the last /movie search + results; follow-ups refine THESE, never a fresh literal search. Cleared by /new.
const lastUserText = new Map(); // userId -> last plain user text (retry)
const lastAiAnswer = new Map(); // userId -> last AI answer (quick actions)
const awaitingEdit = new Map(); // userId -> pending action id (approval-card Edit)
const pendingGif = new Map(); // userId -> { text } when /gif waits for media

const MAX_TURNS = 30; // keep last 30 turns (60 messages) per speaker
// v6.4 speed fix (Hermes slow-fix playbook): the model is only SENT
// the last 6 turns (12 messages). Sending all 30 stored turns on
// every message inflates input tokens and first-byte latency for
// zero gain in a short chat bot — the older turns already roll up
// into the persistent summary. Storage stays at 30 turns.
const CHAT_HISTORY_TURNS = 6;
const MAX_SPEAKERS = 500;
const contexts = new Map(); // `${chatId}:${userId}` -> [{ role, content }]

function historyFor(chatId, userId) {
  const key = `${chatId}:${userId}`;
  return (contexts.get(key) || []).slice();
}

function pushTurn(chatId, userId, userText, assistantText) {
  const key = `${chatId}:${userId}`;
  const turns = contexts.get(key) || [];
  turns.push({ role: 'user', content: userText });
  turns.push({ role: 'assistant', content: assistantText });
  // Trimming a turn moves its user line (short) into the persistent
  // summary for that speaker, so old conversation is not lost entirely.
  while (turns.length > MAX_TURNS * 2) {
    const evicted = turns.shift();
    if (evicted && evicted.role === 'user' && evicted.content) {
      const arr = persistentMemory.summaries[key] || (persistentMemory.summaries[key] = []);
      arr.push(evicted.content.slice(0, 80));
      if (arr.length > 20) arr.shift();
      savePersistentMemory();
    }
  }
  if (!contexts.has(key) && contexts.size >= MAX_SPEAKERS) {
    contexts.delete(contexts.keys().next().value); // drop oldest speaker
  }
  contexts.set(key, turns);
}

function turnsStored(chatId, userId) {
  const turns = contexts.get(`${chatId}:${userId}`) || [];
  return Math.floor(turns.length / 2);
}

// ---------------------------------------------------------------------------
// Inline keyboards (clean Persian text only, no emoji — Silco style)
// ---------------------------------------------------------------------------

// Welcome-card button grid: full-width stacked rows, symbol + short
// label, 1–2 per row. Every button maps to a real handler; the Language
// Button colours — Bot API 9.4 inline button styles (user order v3).
// success (green) = confirm / continue / positive; danger (red) =
// stop / cancel / delete / destructive; primary (blue) = main
// navigation and default actions; no style = the rest.
// NOTE: clients render styles differently — Telegram Web renders
// `success` as blue (same as `primary`), Android renders it green;
// `danger` renders red on both. The phone is the decider for colours.
// styleForCallback() is the single source of truth; the test suite
// asserts every menu button carries its intended style.
function styleForCallback(cb) {
  const d = String(cb || '');
  if (/^confirm:[^:]+:yes$/.test(d)) return 'success';
  if (/^browser:continue$/.test(d)) return 'success';
  if (/^task:[^:]+:resume$/.test(d)) return 'success';
  if (/^stream:(start|resume)$/.test(d)) return 'success';
  if (/^retry:/.test(d)) return 'success';
  if (/^file:(fix|gif|sync)$/.test(d)) return 'success';
  if (/^stream:stop$/.test(d) || /^task:[^:]+:stop$/.test(d)) return 'danger';
  if (d === 'dismiss' || /^confirm:[^:]+:no$/.test(d)) return 'danger';
  if (/^grant:revoke:/.test(d)) return 'danger';
  if (/^menu:/.test(d) || /^cmd:/.test(d) || /^model:set:/.test(d)) return 'primary';
  if (/^sk:/.test(d) || /^pg:/.test(d) || /^help:sec:/.test(d) || /^model:smart:/.test(d)) return 'primary';
  if (/^welcome:/.test(d)) return 'primary';
  if (/^confirm:[^:]+:edit$/.test(d)) return 'primary';
  if (/^factory:/.test(d) || /^tools:/.test(d)) return 'primary';
  return undefined;
}

function btn(text, cb) {
  const b = { text, callback_data: cb };
  const s = styleForCallback(cb);
  if (s) b.style = s;
  return b;
}
// v3 menu — every button routes to a real handler (see the menu map
// in README.md). Sections are the bot's REAL capabilities only; the
// 130 reference skill files are never listed as if they worked.
// All buttons carry their Bot API 9.4 style via btn().
function mainMenuKeyboard() {
  const b = UI_TEXT.buttons;
  return {
    inline_keyboard: [
      [btn('§ راهنما و قوانین', 'menu:help')],
      [btn(b.chat, 'menu:chat')],
      [btn(b.live, 'menu:live'), btn(b.browser, 'menu:browser')],
      [btn(b.accounts, 'menu:accounts'), btn(b.files, 'menu:files')],
      [btn(b.knowledge, 'menu:knowledge'), btn(b.gamedev, 'menu:gamedev')],
      [btn(b.stream, 'menu:stream'), btn(b.system, 'menu:system')],
      [btn(b.factory, 'menu:factory'), btn(b.services, 'menu:services'), btn(b.tools, 'menu:tools')],
      [btn(b.skills, 'menu:skills')],
      [btn(b.memory, 'menu:memory'), btn(b.quota, 'menu:quota')],
      [btn(b.addGroup, 'menu:addgroup'), btn(b.support, 'menu:support')],
    ],
  };
}

// Welcome card keyboard: the collapsible "امکانات" toggle row on top
// (Telegram has no native collapsible sections — the toggle edits the
// message in place), then the same grid.
function welcomeKeyboard(expanded) {
  const rows = [[btn(expanded ? '✦ امکانات ∧' : '✦ امکانات ∨', 'welcome:toggle')]];
  for (const row of mainMenuKeyboard().inline_keyboard) rows.push(row);
  return { inline_keyboard: rows };
}

// Back + Home row — every v3 screen carries it (edit-in-place rule).
function backHomeKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [[btn(b.back, 'menu:back'), btn(b.home, 'menu:home')]] };
}

function backKeyboard() {
  return backHomeKeyboard();
}

// Section keyboards (each button = a real handler in handleCallbackQuery).
function liveKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [btn(b.dollar, 'live:dollar'), btn(b.weather, 'live:weather')],
    [btn(b.news, 'live:news')],
    [btn(b.back, 'menu:back'), btn(b.home, 'menu:home')],
  ] };
}

function browserKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [btn(b.browseOpen, 'browse:open'), btn(b.sessions, 'browse:sessions')],
    [btn(b.back, 'menu:back'), btn(b.home, 'menu:home')],
  ] };
}

function accountsKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [btn(b.login, 'login:start'), btn(b.sessions, 'login:sessions')],
    [btn(b.back, 'menu:back'), btn(b.home, 'menu:home')],
  ] };
}

function filesKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [btn(b.subtitle, 'factory:subtitle'), btn(b.translate, 'factory:translate')],
    [btn(b.gif, 'factory:gif'), btn(b.convert, 'factory:convert')],
    [btn(b.documents, 'menu:documents'), btn(b.audio, 'menu:audio')],
    [btn(b.download, 'cmd:download'), btn(b.image, 'cmd:image')],
    [btn(b.back, 'menu:back'), btn(b.home, 'menu:home')],
  ] };
}

function knowledgeKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [btn(b.research, 'menu:research'), btn(b.medical, 'menu:medical')],
    [btn(b.cinema, 'menu:cinema'), btn(b.sports, 'menu:sports')],
    [btn(b.radio, 'menu:radio'), btn(b.music, 'menu:music')],
    [btn(b.place, 'cmd:place'), btn(b.date, 'cmd:date')],
    [btn(b.back, 'menu:back'), btn(b.home, 'menu:home')],
  ] };
}

function gamedevKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [btn(b.games, 'menu:games'), btn(b.dev, 'menu:dev')],
    [btn(b.back, 'menu:back'), btn(b.home, 'menu:home')],
  ] };
}

function streamKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [btn(b.streamStart, 'stream:start'), btn(b.queue, 'stream:queue')],
    [btn(b.pause, 'stream:pause'), btn(b.resume, 'stream:resume'), btn(b.stop, 'stream:stop')],
    [btn(b.back, 'menu:back'), btn(b.home, 'menu:home')],
  ] };
}

function systemKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [btn(b.status, 'menu:status'), btn(b.disk, 'menu:disk')],
    [btn(b.memory, 'menu:memory'), btn(b.limits, 'menu:limits')],
    [btn(b.model, 'menu:model'), btn(b.quota, 'menu:quota')],
    [btn(b.remind, 'cmd:remind'), btn(b.watchlist, 'cmd:watchlist')],
    [btn(b.watchers, 'cmd:watchers')],
    [btn(b.back, 'menu:back'), btn(b.home, 'menu:home')],
  ] };
}

function factoryKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [btn(b.subtitle, 'factory:subtitle'), btn(b.translate, 'factory:translate')],
    [btn(b.gif, 'factory:gif'), btn(b.convert, 'factory:convert')],
    [btn(b.back, 'menu:back'), btn(b.home, 'menu:home')],
  ] };
}

function servicesKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [btn(b.status, 'menu:status'), btn(b.disk, 'menu:disk')],
    [btn(b.memory, 'menu:memory'), btn(b.limits, 'menu:limits')],
    [btn(b.model, 'menu:model')],
    [btn(b.back, 'menu:back'), btn(b.home, 'menu:home')],
  ] };
}

function toolsKeyboard() {
  const b = UI_TEXT.buttons;
  return { inline_keyboard: [
    [btn(b.disk, 'menu:disk'), btn(b.status, 'menu:status')],
    [btn(b.limits, 'menu:limits'), btn(b.terminal, 'tools:terminal')],
    [btn(b.back, 'menu:back'), btn(b.home, 'menu:home')],
  ] };
}

// ---------------------------------------------------------------------------
// Edit-in-place panels: one live panel per conversation. showPanel edits
// the SAME message; the stack remembers where Back goes. A new message
// is sent ONLY when a step genuinely needs its own (file delivery,
// long answer, progress panel).
// ---------------------------------------------------------------------------
// v6.4: navigation state lives in nav.js (per-chat view stack +
// per-chat navigation stack. The old Map is gone — see showPanel/panelBack.

function panelScreen(key, chatId, userId) {
  const b = UI_TEXT.buttons;
  // Batch K port — dynamic screens (category pages, help sections):
  // handled before the static switch so Back-stack keys like
  // 'cat:media:1' and 'helpsec:live' round-trip through showPanel.
  if (key.startsWith('cat:')) {
    const [, catKey, page] = key.split(':');
    const pg = presentation.categoryPage(catKey, Number(page) || 0, SKILLS.list);
    if (!pg.ok) return null;
    return { text: pg.text, replyMarkup: pg.replyMarkup };
  }
  if (key.startsWith('helpsec:')) {
    const section = groupedCommands().find((s) => s.key === key.slice('helpsec:'.length));
    if (!section) return null;
    const t = presentation.helpSectionText(section);
    if (!t.ok) return null;
    return { text: t.text, replyMarkup: presentation.helpSectionKeyboard() };
  }
  switch (key) {
    case 'home': return { text: UI_TEXT.welcomeCollapsed, replyMarkup: welcomeKeyboard(false) };
    case 'help': return { text: helpText(), replyMarkup: helpKeyboard() };
    case 'commands': { const g = groupedCommands(); return { text: presentation.helpOverviewText(g), replyMarkup: presentation.helpOverviewKeyboard(g) }; }
    case 'skills': return { text: presentation.skillsOverviewText(), replyMarkup: presentation.skillsOverviewKeyboard() };
    case 'chat': return { text: UI_TEXT.submenuChat, replyMarkup: backHomeKeyboard() };
    case 'live': return { text: UI_TEXT.submenuLive, replyMarkup: liveKeyboard() };
    case 'browser': return { text: UI_TEXT.submenuBrowser, replyMarkup: browserKeyboard() };
    case 'accounts': return { text: UI_TEXT.submenuAccounts, replyMarkup: accountsKeyboard() };
    case 'files': return { text: UI_TEXT.submenuFiles, replyMarkup: filesKeyboard() };
    case 'knowledge': return { text: UI_TEXT.submenuKnowledge, replyMarkup: knowledgeKeyboard() };
    case 'gamedev': return { text: UI_TEXT.submenuGamedev, replyMarkup: gamedevKeyboard() };
    case 'stream': return { text: UI_TEXT.submenuStream, replyMarkup: streamKeyboard() };
    case 'system': return { text: UI_TEXT.submenuSystem, replyMarkup: systemKeyboard() };
    case 'factory': return { text: UI_TEXT.submenuFactory, replyMarkup: factoryKeyboard() };
    case 'services': return { text: UI_TEXT.submenuServices, replyMarkup: servicesKeyboard() };
    case 'tools': return { text: UI_TEXT.submenuTools, replyMarkup: toolsKeyboard() };
    case 'memory': return { text: memoryText(chatId, userId), replyMarkup: nextStepsKeyboard('memory') };
    case 'status': return { text: statusText(), replyMarkup: nextStepsKeyboard('status') };
    case 'disk': return { text: diskText(), replyMarkup: nextStepsKeyboard('disk') };
    case 'limits': case 'quota': return { text: limitsText(), replyMarkup: nextStepsKeyboard('limits') };
    case 'model': return { text: modelPickerText(userModel(userId)), replyMarkup: modelPickerKeyboard(userModel(userId)) };
    case 'addgroup': return { text: UI_TEXT.submenuAddGroup, replyMarkup: backHomeKeyboard() };
    case 'support': return { text: UI_TEXT.submenuSupport, replyMarkup: backHomeKeyboard() };
    case 'documents': return { text: UI_TEXT.docAskWhat, replyMarkup: backHomeKeyboard() };
    case 'audio': return { text: UI_TEXT.audioAskWhat, replyMarkup: backHomeKeyboard() };
    case 'research': return { text: '✦ پژوهش\nموضوع مقاله یا کتاب را بنویس؛ از OpenAlex، arXiv، PubMed و DOAJ می‌گردم و با منبع و لینک می‌گویم.', replyMarkup: backHomeKeyboard() };
    case 'medical': return { text: '✚ پزشکی\nنام دارو یا بیماری را بنویس؛ از openFDA و MedlinePlus اطلاعات می‌گیرم.\n' + UI_TEXT.medicalDisclaimer, replyMarkup: backHomeKeyboard() };
    case 'cinema': return { text: '▣ سینما و تلویزیون\nنام فیلم یا سریال را بنویس؛ از TMDB جزئیات، بازیگران، امتیاز و ترند را می‌گیرم. «ترند امروز» هم بگو.', replyMarkup: backHomeKeyboard() };
    case 'sports': return { text: '⚽ ورزش\nلیگ یا تیم را بنویس؛ نتیجه‌ی زنده، جدول و خبر را از FotMob، SofaScore و ESPN می‌گیرم (با ذکر منبع و زمان).', replyMarkup: backHomeKeyboard() };
    case 'radio': return { text: '♪ رادیو و تلویزیون\nنام ایستگاه یا کشور را بنویس؛ از radio-browser (همه‌ی کشورها) جست‌وجو می‌کنم و لینک پخش را می‌دهم.', replyMarkup: backHomeKeyboard() };
    case 'music': return { text: '♫ موسیقی\nنام آهنگ، خواننده یا آلبوم را بنویس؛ از MusicBrainz و iTunes اطلاعات و پیش‌نمایش ۳۰ ثانیه‌ای می‌گیرم. فایل کامل دارای کپی‌رایت را نمی‌دهم.', replyMarkup: backHomeKeyboard() };
    case 'games': return { text: UI_TEXT.gameAskWhat, replyMarkup: backHomeKeyboard() };
    case 'dev': return { text: '⌘ توسعه\nچه بسازم؟ «سایت» یا «بات تلگرام» را بگو و نامش را بده؛ کد واقعی می‌سازم و قبل از تحویل تستش می‌کنم. دیپلوی فقط با تایید صریح تو.', replyMarkup: backHomeKeyboard() };
    default: return null;
  }
}

// v6.4: the navigation stack lives in nav.js now (views are
// descriptors: panel keys re-rendered live, snapshots for command
// answers). The old Map is gone — same behavior, wider coverage:
// showPanel pushes, Back pops, Home resets. The panel message id is
// tracked so Back on any OTHER message never pops (it peeks instead).
async function showPanel(chatId, messageId, key, userId) {
  const screen = panelScreen(key, chatId, userId);
  if (!screen) return false;
  nav.pushView(chatId, { kind: 'panel', key });
  nav.setPanelMessage(chatId, messageId);
  await editHtml(chatId, messageId, screen.text, screen.replyMarkup);
  return true;
}

// Render one stacked view into a message: panel keys re-render live
// (status/disk stay fresh), snapshots replay exactly what was shown.
// Does NOT touch the panel message id — only the panel flow
// (showPanel/panelBack/panelHome) owns that.
async function renderNavView(chatId, messageId, view, userId) {
  if (!view) return panelHome(chatId, messageId, userId);
  if (view.kind === 'panel') {
    const screen = panelScreen(view.key, chatId, userId);
    if (!screen) return panelHome(chatId, messageId, userId);
    await editHtml(chatId, messageId, screen.text, screen.replyMarkup);
    return true;
  }
  if (view.kind === 'snapshot') {
    await editHtml(chatId, messageId, view.text, view.replyMarkup);
    return true;
  }
  return panelHome(chatId, messageId, userId);
}

async function panelBack(chatId, messageId, userId) {
  const prev = nav.popToPrevious(chatId);
  nav.setPanelMessage(chatId, messageId);
  if (!prev) return panelHome(chatId, messageId, userId);
  return renderNavView(chatId, messageId, prev, userId);
}

async function panelHome(chatId, messageId, userId) {
  nav.resetToHome(chatId);
  nav.setPanelMessage(chatId, messageId);
  const screen = panelScreen('home', chatId, userId);
  await editHtml(chatId, messageId, screen.text, screen.replyMarkup);
  return true;
}

// The Back press itself (v6.4). Three cases, one rule: a message
// pops only its OWN history. The panel message pops the stack; a
// standalone message pops only the snapshots it rendered itself
// (chronological — Back walks back through that message's own pages
// to the menu); anything else (approval cards, task bars — views
// that were never pushed) peeks at the stack top without popping, so
// it can never corrupt the panel flow. Always edits the SAME message.
async function navBack(chatId, messageId, userId) {
  const top = nav.peek(chatId);
  if (nav.isPanelMessage(chatId, messageId)) return panelBack(chatId, messageId, userId);
  if (top && top.kind === 'snapshot' && top.messageId === messageId) return panelBack(chatId, messageId, userId);
  if (!top) return panelHome(chatId, messageId, userId);
  return renderNavView(chatId, messageId, top, userId);
}

function modelPickerKeyboard(currentModel) {
  // Batch K port — smart pick on top (smart-model-spec.md): the three
  // options pick live from the probe + measured latencies; the full
  // individual list stays below, every model still selectable by hand.
  // (The live pick + why is shown in modelPickerText above the list.)
  const rows = [
    [btn('✦ بهترین مدل', 'model:smart:best'), btn('► سریع‌ترین مدل', 'model:smart:fastest')],
    [btn('◈ ارزون‌ترین مدل', 'model:smart:cheapest')],
  ];
  for (const m of UI_TEXT.models) rows.push([btn((m.id === currentModel ? '✓ ' : '') + m.label, `model:set:${m.id}`)]);
  // v6.4: Back beside Close — the model screen is a non-root view.
  return nav.ensureBackAndClose({ inline_keyboard: rows });
}

function modelPickerText(currentModel) {
  const pick = liveSmartPick();
  const smartLine = pick.best
    ? `\n${presentation.smartPickText(pick)}`
    : '\nهنوز مدلی پروب نشده؛ بهترین/سریع‌ترین/ارزون‌ترین بعد از پروب مشخص می‌شود.';
  return `<b>مدل گفت‌وگو:</b> <code>${escapeHtml(modelLabel(currentModel))}</code>${smartLine}\nیکی را انتخاب کن:`;
}

// Apply a smart pick: choose the live model for the criterion, set
// it for this user, and say the pick + why in one line.
function applySmartPick(userId, kind) {
  const pick = liveSmartPick();
  const wanted = kind === 'best' ? pick.best : kind === 'fastest' ? pick.fastest : pick.cheapest;
  if (!wanted) return { ok: false, error: 'هنوز مدلی جواب نداده؛ پروب دوباره امتحان می‌کند.' };
  const old = userModel(userId);
  setUserModel(userId, wanted);
  const kindFa = kind === 'best' ? 'بهترین' : kind === 'fastest' ? 'سریع‌ترین' : 'ارزون‌ترین';
  const why = pick.reasons[kind === 'best' ? 'best' : kind === 'fastest' ? 'fastest' : 'cheapest'];
  return {
    ok: true, model: wanted, old,
    text: `${modelPickerText(wanted)}\n<i>${kindFa} انتخاب شد:</i> <code>${escapeHtml(modelLabel(wanted))}</code> — ${escapeHtml(why)}`,
  };
}

// Approval card: تایید / ویرایش / لغو. Nothing consequential runs
// until the owner approves; Edit lets him fix the detail first.
// v6.4: Back row — the card is a view, and Back walks away from it
// to the previous view (the pending action stays pending; saying
// «انجام بده» in chat still consumes it).
function confirmKeyboard(id) {
  const b = UI_TEXT.buttons;
  return nav.ensureBack({
    inline_keyboard: [[
      btn(b.confirm, `confirm:${id}:yes`),
      btn(b.edit, `confirm:${id}:edit`),
      btn(b.cancel, `confirm:${id}:no`),
    ]],
  });
}

function stopKeyboard(id) {
  // v6.4: Back stops the AI task first, then goes back
  // (nav:back:task:<id> — a ticking status edit must never fight the
  // Back render).
  return nav.ensureTaskBack({ inline_keyboard: [[btn(UI_TEXT.buttons.stop, `task:${id}:stop`)]] }, id);
}

// Universal task control bar: running -> [توقف موقت][توقف],
// paused -> [ادامه][توقف]. Stopping really stops the work.
// v6.4: Back row stops the task first, then goes back (same callback).
function taskControlKeyboard(id, paused) {
  const b = UI_TEXT.buttons;
  const row = paused
    ? [btn(b.resume, `task:${id}:resume`), btn(b.stop, `task:${id}:stop`)]
    : [btn(b.pause, `task:${id}:pause`), btn(b.stop, `task:${id}:stop`)];
  return nav.ensureTaskBack({ inline_keyboard: [row] }, id);
}

function progressBar(pct) {
  const filled = Math.round(pct / 10);
  return '[' + '█'.repeat(filled) + '░'.repeat(10 - filled) + '] ' + pct + '٪';
}

// ---------------------------------------------------------------------------
// Formatting: Telegram parse_mode HTML (never MarkdownV2).
// Rules (one place): <b> titles/key labels, <i> asides, <code> numbers /
// commands / paths, <u> sparingly, <s> struck-out old values. Dynamic
// text is escaped FIRST (& < >) or Telegram rejects the message.
// Streaming edits stay PLAIN (no parse_mode) so no half-open tag ever
// goes out; the full HTML is applied only on the final edit, with a
// plain-text fallback on any edit failure.
// The boundary: anything the CODE writes = symbols, HTML-formatted;
// anything the MODEL writes in open chat may use emoji naturally —
// formatFinalAnswer never strips emoji from model text.
// ---------------------------------------------------------------------------

function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function stripHtmlTags(str) {
  return String(str).replace(/<[^>]*>/g, '');
}

const ALLOWED_HTML_TAGS = new Set(['b', 'i', 'u', 's', 'code', 'pre', 'a']);

// Sanitize model text for a final HTML edit: keep balanced allowed
// tags, escape all text nodes. Unbalanced or disallowed tags -> strip
// them all and escape everything (never a broken message).
function formatFinalAnswer(answer) {
  const text = String(answer);
  if (!text.includes('<')) return escapeHtml(text);
  const tokens = [];
  const re = /<\/?([a-zA-Z]+)[^>]*>/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) tokens.push({ type: 'text', value: text.slice(last, m.index) });
    tokens.push({ type: 'tag', raw: m[0], name: m[1].toLowerCase(), closing: m[0].startsWith('</') });
    last = m.index + m[0].length;
  }
  if (last < text.length) tokens.push({ type: 'text', value: text.slice(last) });
  const stack = [];
  for (const t of tokens) {
    if (t.type !== 'tag') continue;
    if (!ALLOWED_HTML_TAGS.has(t.name)) return escapeHtml(stripHtmlTags(text));
    if (!t.closing) stack.push(t.name);
    else if (stack.length && stack[stack.length - 1] === t.name) stack.pop();
    else return escapeHtml(stripHtmlTags(text));
  }
  if (stack.length) return escapeHtml(stripHtmlTags(text));
  return tokens.map((t) => (t.type === 'text' ? escapeHtml(t.value) : t.raw)).join('');
}

// Send with parse_mode HTML; on any failure retry as plain text
// (tags stripped) so the message still lands. Never throws — a dead
// chat must not crash the long-running bot.
async function sendHtml(chatId, body) {
  try {
    return await tg('sendMessage', { chat_id: chatId, parse_mode: 'HTML', ...body });
  } catch (err) {
    try {
      const plain = { ...body, text: stripHtmlTags(body.text || '') };
      return await tg('sendMessage', { chat_id: chatId, ...plain });
    } catch { return null; }
  }
}

async function editHtml(chatId, messageId, text, replyMarkup) {
  const body = { chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML' };
  if (replyMarkup) body.reply_markup = replyMarkup;
  try {
    return await tg('editMessageText', body);
  } catch (err) {
    try {
      const plain = { chat_id: chatId, message_id: messageId, text: stripHtmlTags(text) };
      if (replyMarkup) plain.reply_markup = replyMarkup;
      return await tg('editMessageText', plain);
    } catch { return null; }
  }
}

// Telegram chat action ("typing…" at the top of the chat), mapped to
// the real phase. Sending a message clears it; never leave it hanging.
async function sendAction(chatId, action) {
  try { await tg('sendChatAction', { chat_id: chatId, action }); } catch { /* ignore */ }
}

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(1)} GB`;
}

// Persian text rendering font: Vazirmatn first (devcontainer installs
// it), then Noto Naskh Arabic, then DejaVu. Never a missing font crash.
function findPersianFont() {
  const candidates = [
    '/usr/share/fonts/truetype/vazirmatn/Vazirmatn-Regular.ttf',
    '/usr/share/fonts/truetype/vazirmatn/Vazirmatn-Bold.ttf',
    '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  ];
  for (const f of candidates) {
    try { if (fs.existsSync(f)) return f; } catch { /* next */ }
  }
  return null;
}

// Multipart file upload built by hand (no new deps).
function buildMultipart(fields, file) {
  const boundary = '----mini-hermes-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  const chunks = [];
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null) continue;
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  if (file) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType || 'application/octet-stream'}\r\n\r\n`));
    chunks.push(file.data);
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), boundary };
}

async function sendTelegramFile(method, chatId, filePath, filename, caption) {
  const data = fs.readFileSync(filePath);
  const ext = (filename.split('.').pop() || '').toLowerCase();
  const contentType = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
    mp4: 'video/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', pdf: 'application/pdf',
    srt: 'text/plain', vtt: 'text/plain', txt: 'text/plain', md: 'text/plain',
  }[ext] || 'application/octet-stream';
  const field = method === 'sendPhoto' ? 'photo'
    : method === 'sendVideo' ? 'video'
    : method === 'sendAudio' ? 'audio'
    : method === 'sendAnimation' ? 'animation' : 'document';
  const { body, boundary } = buildMultipart(
    { chat_id: String(chatId), ...(caption ? { caption } : {}) },
    { field, filename, contentType, data },
  );
  const res = await fetch(`${TELEGRAM_API_BASE}/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    body,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.ok === false) throw new Error(`Telegram ${method} failed: ${res.status} ${out.description || ''}`);
  return out.result;
}

// Download a Telegram file to /tmp (Bot API 20 MB limit is checked
// by the caller BEFORE this runs, from the message's file_size).
async function downloadTelegramFile(fileId, destPath) {
  const info = await tg('getFile', { file_id: fileId });
  const filePath = info.file_path;
  if (!filePath) throw new Error('getFile returned no file_path');
  const res = await fetch(`${TELEGRAM_API_BASE}/file/bot${BOT_TOKEN}/${filePath}`);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buf);
  return { filePath, size: buf.length, telegramSize: info.file_size };
}

// ---------------------------------------------------------------------------
// Local info texts (real data only)
// ---------------------------------------------------------------------------

function diskText() {
  const d = diskInfo();
  const diskLines = d.ok
    ? [`کل: <code>${fmtGB(d.total)}</code>`, `استفاده شده: <code>${fmtGB(d.used)}</code>`, `آزاد: <code>${fmtGB(d.free)}</code>`]
    : ['خوانده نشد.'];
  const totalTools = Object.keys(TOOLS).length;
  const installedTools = Object.values(TOOLS).filter(Boolean).length;
  const missingTools = Object.entries(TOOLS).filter(([, v]) => !v).map(([k]) => k);
  const toolLines = [`نصب شده: <code>${installedTools}</code> از <code>${totalTools}</code> ابزار`];
  if (missingTools.length) toolLines.push(`نصب نیست: <code>${missingTools.join('، ')}</code>`);
  // Batch K port: short structured answer (bold headings + short
  // lists, never a wall of text) via presentation.formatPanel.
  return presentation.formatPanel('▤ وضعیت دیسک', [
    { heading: 'دیسک', lines: diskLines },
    { heading: 'فایل‌ها', lines: [
      `مهارت‌ها: <code>${SKILLS.count}</code> فایل`,
      `لاگ ربات: <code>${fileSizeKB(path.join(__dirname, 'mini-hermes.log'))}</code>`,
      `حافظه‌ی ماندگار: <code>${(memoryFileSize() / 1024).toFixed(1)} KB</code> از <code>${MEMORY_CAP_LABEL}</code>`,
    ] },
    { heading: 'ابزارها', lines: toolLines },
  ]);
}

function statusText() {
  const keys = [GEMINI_API_KEY, GEMINI_API_KEY_2].filter(Boolean).length;
  return presentation.formatPanel('● وضعیت ربات', [
    { heading: 'ربات', lines: [
      `روشن از <code>${Math.floor(process.uptime() / 60)}</code> دقیقه پیش`,
      `رم مصرفی: <code>${(process.memoryUsage().rss / 1048576).toFixed(0)} MB</code>`,
      `رم آزاد سیستم: <code>${(os.freemem() / 1073741824).toFixed(1)} GB</code> از <code>${(os.totalmem() / 1073741824).toFixed(1)} GB</code>`,
      `Node: <code>${process.version}</code>`,
      'پولینگ: <code>فعال</code>',
    ] },
    { heading: 'مدل', lines: [
      modelProbeLine(),
      `کلیدهای هوش مصنوعی: <code>${keys}</code> عدد تنظیم شده`,
      `مهارت‌ها: <code>${SKILLS.count}</code> فایل`,
    ] },
    { heading: 'سرویس‌ها', lines: [streamDaemonLine(), healDiagnosisLine()] },
    { heading: '◔ سهمیه', lines: quotaLines() },
  ]);
}

function limitsText() {
  return presentation.formatPanel('⊘ محدودیت‌ها', [
    { heading: 'سهمیه‌ی Codespaces', lines: [
      `سهمیه‌ی Codespaces: <code>${QUOTA.coreHoursPerMonth}</code> core-hour در ماه`,
      `روی ۲ هسته: حدود <code>${QUOTA.hoursPerDay2Core}</code> ساعت در روز`,
      `توقف خودکار پس از <code>${QUOTA.idleStopMinutesDefault}</code> دقیقه بیکاری (حداکثر <code>${QUOTA.idleStopMinutesMax}</code> دقیقه)`,
      `دیسک: <code>${QUOTA.diskGB} GB</code>؛ رم: <code>${QUOTA.ramGB} GB</code>`,
    ] },
    { heading: 'نکته', lines: [
      'کارتی ثبت نیست، پس هزینه‌ی غافلگیرکننده‌ای نیست؛ وقتی سهمیه تمام شود، کداسپیس تا ماه بعد روشن نمی‌شود.',
      'ربات فقط وقتی کداسپیس روشن است زنده است؛ خودش نمی‌تواند خودش را روشن کند.',
    ] },
    { heading: '◔ سهمیه', lines: quotaLines() },
  ]);
}

// Quota block: measured run time of this bot (quota.js), shared by
// /limits and /status and the «سهمیه» menu button. The figures are the
// bot's own measured minutes, not GitHub's official remaining quota —
// the disclaimer line says so in the message itself.
function quotaLines() {
  const s = quota.snapshot();
  const lines = [
    `امروز: <code>${quota.fmtDuration(s.dayUsed)}</code> استفاده شده، <code>${quota.fmtDuration(s.dayRemaining)}</code> مانده (سقف <code>${quota.fmtDuration(s.dailyBudgetMin)}</code>)`,
    `این ماه: <code>${quota.fmtDuration(s.monthUsed)}</code> استفاده شده، <code>${quota.fmtDuration(s.monthRemaining)}</code> مانده (سقف <code>${quota.fmtDuration(s.monthlyBudgetMin)}</code>)`,
    `نشست فعلی: <code>${quota.fmtDuration(s.sessionMin)}</code>`,
    `روزهای مانده‌ی ماه: <code>${s.daysLeft}</code> روز — برای رسیدن تا آخر ماه، روزی حدود <code>${quota.fmtDuration(s.paceMinPerDay)}</code>`,
  ];
  if (s.dayWarn) lines.push('! هشدار: سهمیه‌ی امروزت کمتر از ۱۵ دقیقه مانده.');
  if (s.monthWarn) lines.push('! هشدار: سهمیه‌ی این ماهت کمتر از ۵ ساعت مانده.');
  lines.push('این عددها زمان اندازه‌گیری‌شده‌ی روشن بودن همین ربات‌اند، نه سهمیه‌ی واقعی گیت‌هاب؛ اگر کداسپیس برای کار دیگری هم روشن بوده، سهمیه‌ی واقعی کمتر است.');
  return lines;
}

function quotaBlockText() {
  return ['<b>◔ سهمیه (زمان روشن بودن ربات):</b>', ...quotaLines()].join('\n');
}

function memoryText(chatId, userId) {
  const key = `${chatId}:${userId}`;
  const summaries = (persistentMemory.summaries[key] || []).length;
  const facts = Object.keys(persistentMemory.facts[userId] || {}).length;
  return presentation.formatPanel('◉ حافظه', [
    { heading: 'گفت‌وگو', lines: [
      `گفت‌وگوی جاری: <code>${turnsStored(chatId, userId)}</code> نوبت (سقف <code>۳۰</code> نوبت در رم)`,
      `خلاصه‌های قدیمی ذخیره‌شده: <code>${summaries}</code>`,
    ] },
    { heading: 'ذخیره‌شده', lines: [
      `حقایق ثبت‌شده‌ی تو: <code>${facts}</code>`,
      `فایل حافظه: <code>${(memoryFileSize() / 1024).toFixed(1)} KB</code> از <code>${MEMORY_CAP_LABEL}</code>`,
    ] },
    { heading: 'نکته', lines: ['حافظه وقتی کداسپیس خاموش شود از رم می‌رود، ولی خلاصه‌ها و حقایق در فایل می‌مانند.'] },
  ]);
}

// The command registry — the single source of truth for /help and for
// the unknown-command reply. A command that is not in this list does not
// exist; /help never lists anything else, so the bot can never invent
// a capability in its own help text.
const COMMANDS = [
  { name: 'start', desc: 'منوی دکمه‌ها' },
  { name: 'help', desc: 'همین راهنما' },
  { name: 'model', desc: 'انتخاب مدل گفت‌وگو' },
  { name: 'new', desc: 'شروع گفت‌وگوی تازه (پاک کردن زمینه)' },
  { name: 'status', desc: 'وضعیت ربات' },
  { name: 'disk', desc: 'وضعیت دیسک' },
  { name: 'selftest', desc: 'خودآزمایی ربات: دیسک، کلیدها، ابزارها' },
  { name: 'clean', desc: 'پاک کردن کش/لاگ/فایل‌های موقت' },
  { name: 'cleanup', desc: 'پاک‌سازی فایل‌های دانلود/ساخته‌شده (با تایید)' },
  { name: 'limits', desc: 'محدودیت‌ها و سهمیه' },
  { name: 'memory', desc: 'وضعیت حافظه' },
  { name: 'scan', desc: 'اسکن دیسک با نوار پیشرفت' },
  { name: 'readiness', desc: 'آمادگی ابزارها و قابلیت‌ها: /readiness' },
  { name: 'clear-memory', desc: 'پاک کردن حافظه‌ی گفت‌وگو (با تایید)' },
  { name: 'run', desc: 'دستور فقط-خواندنی (df -h ، du -sh ، ls ، node --version)' },
  { name: 'cancel', desc: 'لغو کار در حال اجرا' },
  { name: 'secrets', desc: 'فهرست نام کلیدهای ذخیره‌شده (فقط نام، نه مقدار)' },
  { name: 'secret', desc: 'گرفتن یک کلید ذخیره‌شده: /secret <نام>' },
  { name: 'addkey', desc: 'افزودن کلید تازه در چت خصوصی: /addkey <نام>' },
  { name: 'access', desc: 'دسترسی‌های گروه (فقط مالک، در گروه)' },
  { name: 'gif', desc: 'ساخت گیف از عکس یا ویدیو (با متن فارسی)' },
  // v3 commands — each maps to a real tool handler below.
  { name: 'search', desc: 'جست‌وجوی زنده: /search <سوال>' },
  { name: 'weather', desc: 'آب‌وهوا: /weather <شهر>' },
  { name: 'dollar', desc: 'قیمت دلار (منبع + زمان)' },
  { name: 'news', desc: 'اخبار امروز' },
  { name: 'browse', desc: 'باز کردن صفحه با مرورگر: /browse <آدرس>' },
  { name: 'login', desc: 'ورود به سایت با مرورگر: /login <آدرس>' },
  { name: 'stream', desc: 'پخش گروهی: /stream <فایل> (در گروه)' },
  { name: 'research', desc: 'جست‌وجوی مقاله و کتاب: /research <موضوع>' },
  { name: 'drug', desc: 'اطلاعات دارو: /drug <نام دارو>' },
  { name: 'movie', desc: 'اطلاعات فیلم/سریال: /movie <نام>' },
  { name: 'scores', desc: 'نتیجه‌ی زنده‌ی فوتبال: /scores <لیگ یا تیم>' },
  { name: 'radio', desc: 'جست‌وجوی ایستگاه رادیو: /radio <نام>' },
  { name: 'music', desc: 'جست‌وجوی آهنگ/خواننده: /music <نام>' },
  { name: 'doc', desc: 'ساخت سند: /doc <docx|xlsx|pptx|pdf> <عنوان>' },
  { name: 'game', desc: 'ساخت بازی: /game <ژانر>' },
  { name: 'site', desc: 'ساخت سایت: /site <نام>' },
  { name: 'bot', desc: 'ساخت اسکافلد بات تلگرام: /bot <نام>' },
  { name: 'userbot', desc: 'وضعیت یوزربات و راه ورود آن: /userbot' },
  { name: 'mcp', desc: 'کار با تلگرام به‌عنوان حساب کاربری: /mcp <status|dialogs|history|info|send|click>' },
  { name: 'readpage', desc: 'خواندن متن صفحه: /readpage <آدرس>' },
  { name: 'config', desc: 'ساخت پیکربندی: /config <devcontainer|env|workflow> <نام>' },
  { name: 'arxiv', desc: 'جست‌وجوی پیش‌چاپ: /arxiv <موضوع>' },
  { name: 'pubmed', desc: 'جست‌وجوی مقاله‌ی پزشکی: /pubmed <موضوع>' },
  { name: 'download', desc: 'دانلود ویدیو/صدا: /download <آدرس>' },
  { name: 'image', desc: 'ساخت عکس: /image <موضوع>' },
  { name: 'remind', desc: 'یادآوری: /remind <دقیقه> <متن>' },
  { name: 'reminders', desc: 'فهرست یادآوری‌ها' },
  { name: 'cancelremind', desc: 'لغو یادآوری: /cancelremind <شناسه>' },
  { name: 'note', desc: 'یادداشت: /note <متن>' },
  { name: 'notes', desc: 'فهرست یادداشت‌ها' },
  { name: 'watch', desc: 'دیده‌بان صفحه: /watch <آدرس>' },
  { name: 'watchers', desc: 'فهرست دیده‌بان‌ها' },
  { name: 'unwatch', desc: 'حذف دیده‌بان: /unwatch <شناسه>' },
  { name: 'watchlist', desc: 'فهرست تماشا: /watchlist add <نام> | done <نام> | del <نام>' },
  { name: 'date', desc: 'تاریخ امروز (میلادی + جلالی) یا تبدیل تاریخ' },
  { name: 'place', desc: 'مکان‌یابی: /place <نام مکان>' },
  { name: 'speak', desc: 'خواندن بلند متن: /speak <متن>' },
  { name: 'apitap', desc: 'ApiTap: /apitap discover <آدرس>' },
  { name: 'whois', desc: 'اطلاعات دامنه: /whois <دامنه>' },
];

function helpText() {
  // v6.1 presentation: /help is a tidy menu, never a wall. The full
  // command list lives behind the "§ همه‌ی دستورها" screen (menu:
  // commands) — one tap away, never dumped into the chat.
  return [
    '<b>§ راهنما</b>',
    'من مینی‌هرمس هستم؛ متن، ویس، عکس یا فایل بفرست.',
    'هر سوالی بپرس؛ اگر جوابش به‌روز است، از منبع زنده می‌گیرم و منبع و زمان را می‌گویم.',
    'از منوی زیر شروع کن — «§ همه‌ی دستورها» فهرست کامل دستورهاست.',
  ].join('\n');
}

// The full command list, grouped by topic (Batch K port) — one
// section per screen, opened from the overview with buttons. The
// flat 55-line dump is gone; every command still appears exactly
// once, in its section (groupCommands puts strays in «دیگر»).
function groupedCommands() {
  return presentation.groupCommands(COMMANDS);
}

// Back-compat: the old flat list, now grouped with section headings
// (kept only for callers that need the whole list as text).
function commandsText() {
  const lines = ['<b>§ همه‌ی دستورها:</b>'];
  for (const s of groupedCommands()) {
    lines.push(`<b>${s.label}:</b>`);
    for (const c of s.commands) lines.push(`<code>/${c.name}</code> — ${c.desc}`);
  }
  lines.push('فایل بفرست تا بخوانمش: عکس، ویس، ویدیو، سند — تا <code>۲۰ مگابایت</code>.');
  lines.push('در چت خصوصی هر پیامی جواب داده می‌شود؛ در گروه فقط با منشن، ریپلای یا صدا زدن نام من (هرمس / مینی هرمس / مینی)، و فقط برای مالک یا کسانی که مالک به آن‌ها دسترسی داده.');
  return lines.join('\n');
}

// Help keyboard: the categorized main menu + the full-list screen.
function helpKeyboard() {
  const rows = mainMenuKeyboard().inline_keyboard.slice();
  rows.push([btn('§ همه‌ی دستورها', 'menu:commands')]);
  rows.push([btn(UI_TEXT.buttons.back, 'menu:back'), btn(UI_TEXT.buttons.home, 'menu:home')]);
  return { inline_keyboard: rows };
}

function unknownCommandText(name) {
  // v6.1 presentation: a short reply + the menu (the caller attaches
  // mainMenuKeyboard). Never the ~35-command wall again — /stop used
  // to dump the whole list into the chat.
  return `<b>${UI_TEXT.unknownCommand(escapeHtml(name))}</b>\nاز منوی زیر انتخاب کن؛ همه‌ی کارها آن‌جاست.`;
}

// ---------------------------------------------------------------------------
// Pending confirmations (in-memory, 5-minute expiry)
// ---------------------------------------------------------------------------

let pendingCounter = 0;
const pendingActions = new Map(); // id -> { kind, userId, chatId, messageId }

function confirmTextFor(kind, detail) {
  const note = detail ? `\nیادداشت: ${escapeHtml(detail)}` : '';
  if (kind === 'clear-memory') return `<b>حافظه‌ی گفت‌وگوی تو پاک شود؟</b>\nاین کار برگشت ندارد.${note}`;
  if (kind === 'file-delete') return `<b>فایل «${escapeHtml(detail || '')}» حذف شود؟</b>\nاین کار برگشت ندارد — فایل از پوشه‌ی مجاز سرور پاک می‌شود.${note}`;
  if (kind === 'purchase') return `<b>خرید انجام شود؟</b>${note}\nبدون تایید تو هیچ پولی جابه‌جا نمی‌شود.`;
  if (kind === 'secret-store') return `<b>کلید «${escapeHtml(detail || '')}» ذخیره شود؟</b>\nفقط برچسب نشان داده می‌شود؛ مقدار کلید هرگز در چت برنمی‌گردد.${note}`;
  if (kind === 'game-build') return `<b>بازی «${escapeHtml(detail || 'بازی')}» ساخته شود؟</b>${note}`;
  if (kind === 'site-build') return `<b>سایت «${escapeHtml(detail || 'سایت')}» ساخته شود؟</b>${note}`;
  if (kind === 'doc-build') return `<b>سند «${escapeHtml(detail || 'سند')}» ساخته شود؟</b>${note}`;
  return `این کار انجام شود؟${note}`;
}

// v6.1 readiness cache: checkReadiness() runs ONCE (first use —
// startup fires it in the background) and every gate reuses the
// result. Never logs values, only missing ids (see startup log).
let readinessPromise = null;
function getReadiness() {
  if (!readinessPromise) readinessPromise = readiness.checkReadiness();
  return readinessPromise;
}

// Register a pending action (approval card): one id, one 5-minute
// expiry. On expiry the card is either edited to "لغو شد (زمان تایید
// گذشت)" (expire 'cancel' — standalone proposal/confirm messages) or
// has its buttons stripped in place (expire 'strip' — the تایید/لغو
// pair attached to an AI answer, whose text must survive).
function registerPendingAction({ kind, userId, chatId, messageId, expire = 'cancel', ...extra }) {
  const id = `p${Date.now()}-${++pendingCounter}`;
  pendingActions.set(id, { id, kind, userId, chatId, messageId, ...extra });
  setTimeout(() => {
    const p = pendingActions.get(id);
    if (!p) return;
    pendingActions.delete(id);
    if (expire === 'strip') {
      tg('editMessageReplyMarkup', { chat_id: p.chatId, message_id: p.messageId, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    } else {
      editHtml(p.chatId, p.messageId, `${UI_TEXT.cancelled} (زمان تایید گذشت)`).catch(() => {});
    }
  }, 5 * 60 * 1000).unref?.();
  return id;
}

async function createConfirm(msg, kind, detail, extra = {}) {
  const id = registerPendingAction({
    kind, userId: msg.from?.id || 0, chatId: msg.chat.id, messageId: 0,
    detail: detail || '', ...extra,
  });
  const sent = await sendHtml(msg.chat.id, {
    text: confirmTextFor(kind, detail),
    reply_markup: confirmKeyboard(id),
    reply_to_message_id: msg.message_id,
  });
  const p = pendingActions.get(id);
  if (p) p.messageId = sent.message_id;
  return id;
}

// ---------------------------------------------------------------------------
// v6.1 build proposals + execution (single-confirm rule).
// One approval consumes the request; the build starts IMMEDIATELY —
// no second confirmation round, ever. The proposal message carries
// تایید/لغو ONLY (contextualItems with proposalId); the build runs
// the file-creation tool for real, verifies on disk, and SENDS the
// file as a document. A "built" message goes out ONLY after the file
// is verified AND attached.
// ---------------------------------------------------------------------------

// The last game file, kept as a STABLE copy (builders delete their
// temp file after sending; the stable copy survives for "فایلشو
// بفرست" and the edit loop).
function recordLastGame(userId, { path: srcPath, name, title, prompt, genre, chatId }) {
  const stable = path.join(os.tmpdir(), `mini-hermes-last-game-${userId}.html`);
  try { fs.copyFileSync(srcPath, stable); } catch { return null; }
  const entry = {
    path: stable, name: name || 'game.html', title: title || 'بازی',
    prompt: prompt || '', genre: genre || null, chatId, updatedAt: Date.now(),
  };
  lastGame.set(userId, entry);
  return entry;
}

// Template-genre game: buildGame + verifyGame + sendTelegramFile.
// Returns { ok, bytes, genre } or { ok:false, error }. The file is
// recorded as lastGame (stable copy) before the temp file is removed.
async function buildAndSendGame(chatId, userId, { genre, title, prompt }) {
  const g = games.normalizeGenre ? games.normalizeGenre(genre) : String(genre || 'runner').toLowerCase();
  const name = `${title}.html`;
  const outPath = path.join(os.tmpdir(), `mini-hermes-game-${Date.now()}.html`);
  fs.writeFileSync(outPath, games.buildGame(g, title), 'utf8');
  const v = await games.verifyGame(outPath, { mock: mocks.mockOn('GAME_SMOKE_MOCK') });
  if (!v.ok) {
    try { fs.unlinkSync(outPath); } catch { /* ignore */ }
    return { ok: false, error: v.error || 'تایید بازی ناموفق بود.' };
  }
  const bytes = fs.statSync(outPath).size;
  await sendTelegramFile('sendDocument', chatId, outPath, name,
    `بازی ساخته شد و تایید شد: سینتکس درست، صفحه بدون خطای کنسول بالا آمد. (${g})`);
  recordLastGame(userId, { path: outPath, name, title, prompt: prompt || title, genre: g, chatId });
  try { fs.unlinkSync(outPath); } catch { /* ignore */ }
  return { ok: true, bytes, genre: g };
}

// Any game build for a proposal: template genre -> the template
// pipeline; anything else -> the AI generator (gamedev.generateGame,
// verified on disk before it returns ok). Sends the file itself.
async function runGameBuild(p) {
  const genre = p.genre || buttons.extractGameGenre(p.prompt || '') || null;
  const title = p.title || 'بازی';
  if (genre && (games.GENRES_2D.includes(genre) || games.GENRES_3D.includes(genre))) {
    const built = await buildAndSendGame(p.chatId, p.userId, { genre, title, prompt: p.prompt });
    return built.ok
      ? { ok: true, summary: `بازی «${title}» ساخته و تایید شد — ${built.bytes} بایت.` }
      : built;
  }
  const g = await gamedev.generateGame({ prompt: p.prompt || title, title });
  if (!g.ok) return { ok: false, error: g.error };
  await sendTelegramFile('sendDocument', p.chatId, g.path, `${title}.html`,
    `بازی ساخته شد و تایید شد: ${g.bytes} بایت.`);
  recordLastGame(p.userId, { path: g.path, name: `${title}.html`, title, prompt: p.prompt || title, genre: genre || 'ai', chatId: p.chatId });
  return { ok: true, summary: `بازی «${title}» ساخته و تایید شد — ${g.bytes} بایت.` };
}

// Single-file site build (dev.buildSite + dev.verifySite + send).
async function runSiteBuild(p) {
  const title = p.title || 'سایت من';
  const rest = (p.prompt || '').replace(/.*سایت بساز\s*/, '').trim();
  const kind = ((rest.split(/\s+/)[0] || 'landing')).toLowerCase();
  const outPath = path.join(os.tmpdir(), `mini-hermes-site-${Date.now()}.html`);
  fs.writeFileSync(outPath, dev.buildSite(title, kind), 'utf8');
  const v = await dev.verifySite(outPath, { mock: mocks.mockOn('GAME_SMOKE_MOCK') });
  if (!v.ok) {
    try { fs.unlinkSync(outPath); } catch { /* ignore */ }
    return { ok: false, error: v.error || 'تایید سایت ناموفق بود.' };
  }
  const bytes = fs.statSync(outPath).size;
  await sendTelegramFile('sendDocument', p.chatId, outPath, 'index.html',
    'سایت ساخته شد و تایید شد: سینتکس درست، صفحه بدون خطای کنسول بالا آمد. دیپلوی فقط با تایید صریح تو.');
  try { fs.unlinkSync(outPath); } catch { /* ignore */ }
  return { ok: true, summary: `سایت «${title}» ساخته و تایید شد — ${bytes} بایت.` };
}

// Document build (docs.createDoc + send). Kind from the prompt
// (اکسل/پاورپوینت/pdf, else docx), like the free-text route.
async function runDocBuild(p) {
  const prompt = p.prompt || '';
  const kind = /xlsx|اکسل/.test(prompt) ? 'xlsx' : /pptx|پاورپوینت/.test(prompt) ? 'pptx' : /pdf/i.test(prompt) ? 'pdf' : 'docx';
  const title = (p.title && p.title !== 'سند') ? p.title : 'سند';
  const outPath = path.join(os.tmpdir(), `mini-hermes-doc-${Date.now()}.${kind}`);
  const r = await docs.createDoc(kind, outPath, title, []);
  if (!r.ok) return { ok: false, error: r.error || 'ساخت سند ناموفق بود.' };
  const bytes = fs.statSync(outPath).size;
  await sendTelegramFile('sendDocument', p.chatId, outPath, `${title}.${kind}`,
    `سند ساخته شد: ${kind} — ${r.paragraphs || r.rows || r.slides || r.pages || ''} مورد — ${r.verified ? r.verified.bytes : bytes} بایت`);
  try { fs.unlinkSync(outPath); } catch { /* ignore */ }
  return { ok: true, summary: `سند «${title}» ساخته شد — ${bytes} بایت.` };
}

// Send a REAL build proposal: short Persian text naming the build +
// the تایید/لغو pair ONLY. Game proposals are readiness-gated: if a
// needed capability is missing, NO proposal goes out — a plain
// message names the missing piece instead.
async function sendBuildProposal(msg, { kind, prompt, genre, title }) {
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  if (kind === 'game-build') {
    const r = await getReadiness();
    const missing = readiness.readyFor(r, ['node', 'game-builder', 'gamedev-ai']);
    if (missing.length) {
      const labels = missing.map((id) => (r.checks.find((c) => c.id === id) || {}).label || id);
      const line = missing.includes('gamedev-ai')
        ? 'هوش مصنوعی وصل نیست، نمی‌تونم بازی بسازم.'
        : `نمی‌تونم بازی بسازم — این‌ها آماده نیست: ${labels.join('، ')}`;
      await sendHtml(chatId, { text: line, reply_to_message_id: msg.message_id });
      return null;
    }
  }
  const text = kind === 'game-build'
    ? `بازی «${title}» رو بسازم؟${genre ? ` (ژانر: ${genre})` : ''}`
    : kind === 'site-build' ? `سایت «${title}» رو بسازم؟`
    : `سند «${title}» رو بسازم؟`;
  const id = registerPendingAction({
    kind, userId, chatId, messageId: 0, prompt: prompt || '', genre: genre || null, title,
  });
  const sent = await sendHtml(chatId, {
    text,
    reply_markup: contextualKeyboard({ proposalId: id }),
    reply_to_message_id: msg.message_id,
  });
  const p = pendingActions.get(id);
  if (p) p.messageId = sent.message_id;
  return id;
}

// Run a confirmed build NOW: edit the proposal message to the
// processing state (with the existing task stop button), run the real
// build, send the file, then edit the message to the verified success
// line (bytes) or the EXACT honest error. Never a fake success.
async function executeProposalBuild(p) {
  const buildTask = {
    id: `b${Date.now()}-${++taskCounter}`, chatId: p.chatId, userId: p.userId,
    cancelled: false, messageId: p.messageId, lastText: 'در حال ساخت…',
  };
  const prevTask = runningTasks.get(p.userId);
  runningTasks.set(p.userId, buildTask);
  await editHtml(p.chatId, p.messageId, 'در حال ساخت…', stopKeyboard(buildTask.id));
  let result;
  try {
    if (p.kind === 'game-build') result = await runGameBuild(p);
    else if (p.kind === 'site-build') result = await runSiteBuild(p);
    else if (p.kind === 'doc-build') result = await runDocBuild(p);
    else result = { ok: false, error: 'نوع ساخت ناشناخته است.' };
  } catch (err) {
    result = { ok: false, error: err.message };
  }
  if (prevTask) runningTasks.set(p.userId, prevTask);
  else runningTasks.delete(p.userId);
  if (buildTask.cancelled) return result; // the stop handler already edited the message
  if (result.ok) {
    await editHtml(p.chatId, p.messageId, `${UI_TEXT.done} ${escapeHtml(result.summary || '')}`);
  } else {
    await editHtml(p.chatId, p.messageId, `ساخته نشد: ${escapeHtml(result.error || '')}`);
  }
  return result;
}

// An explicit free-text build request -> { kind, prompt, genre, title }
// or null. ("یه بازی سه‌بعدی می‌خوام", "سایت بساز", "ورد بساز",
// "یه backgammon درست کن" — the v4.1 game patterns route here too,
// so a free-text build ALWAYS proposes first; only the /game, /site,
// /doc slash commands build immediately.)
function detectExplicitBuild(text) {
  const t = String(text || '');
  if ((/بازی/.test(t) && /(بساز|می‌خوام|میخوام|درست کن|بسازی|می‌سازی|میسازی)/.test(t))
    || (/backgammon|تخته.?نرد/i.test(t) && /(درست کن|بساز|می‌خوام|میخوام|بسازی)/.test(t))
    || (/^تخته.?نرد$|^backgammon$/i.test(t.trim()))) {
    const genre = buttons.extractGameGenre(t);
    return {
      kind: 'game-build', prompt: t, genre,
      title: genre === 'backgammon' ? 'تخته‌نرد' : genre === '3d' ? 'بازی سه‌بعدی' : genre ? `بازی ${genre}` : 'بازی',
    };
  }
  if (/سایت|وب.?سایت/.test(t) && /(بساز|می‌خوام|میخوام|درست کن|بسازی)/.test(t)) {
    return { kind: 'site-build', prompt: t, genre: null, title: 'سایت' };
  }
  if (/(سند|ورد|اکسل|پاورپوینت)/.test(t) && /(بساز|می‌خوام|میخوام|درست کن|بسازی)/.test(t)) {
    return { kind: 'doc-build', prompt: t, genre: null, title: 'سند' };
  }
  return null;
}

// A change request on the last game ("فرمون رو بزرگتر کن"): game-ish
// words or change verbs, and NOT a new build, approval, or send-file
// request. Heuristic on purpose — a miss just falls through to the
// normal chat handling; a hit edits the game file in place.
function isGameChangeRequest(text) {
  const t = String(text || '');
  if (buttons.isApprovalText(t) || buttons.isSendFileText(t)) return false;
  if (detectExplicitBuild(t)) return false;
  if (/بازی بساز|بازی.*(درست کن|بساز)|سایت بساز|سند بساز|ورد بساز|اکسل بساز|پاورپوینت بساز|بات بساز/.test(t)) return false;
  return /(تغییر|عوض|اضافه|حذف|بزرگ|کوچیک|کوچک|سریع|کند|آهسته|رنگ|صدا|موزیک|مرحله|امتیاز|سرعت|دشوار|آسون|آسان|سخت|پرش|ماشین|موتور|فرمون|بازیکن|دشمن|توپ|کاراکتر|دکمه|صفحه|پس‌زمینه|پس زمینه)/.test(t);
}

// The Long Ride loop, step 2–4: apply a change request to the last
// game file (verified; the original is untouched on failure), then
// send the UPDATED file with a short caption naming the change.
async function handleGameChange(msg, cleanText) {
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  const g = lastGame.get(userId);
  if (!g || !fs.existsSync(g.path)) {
    await sendHtml(chatId, { text: 'فایل بازی پیدا نشد؛ بگو چه بازی‌ای بسازم تا از اول بسازمش.' });
    return;
  }
  const status = await sendHtml(chatId, { text: 'در حال اعمال تغییر…' });
  const r = await gamedev.editGame({ filePath: g.path, changeRequest: cleanText });
  if (!r.ok) {
    const line = `تغییر اعمال نشد: ${escapeHtml(r.error || '')}`;
    if (status) await editHtml(chatId, status.message_id, line);
    else await sendHtml(chatId, { text: line });
    return;
  }
  g.updatedAt = Date.now();
  await sendTelegramFile('sendDocument', chatId, g.path, g.name,
    `بازی به‌روز شد: ${escapeHtml(cleanText.slice(0, 120))} — ${r.bytes} بایت، ${r.blocks} تغییر.`);
  if (status) await editHtml(chatId, status.message_id, UI_TEXT.done);
}

// "فایلشو بفرست": send the last game now; if the file is gone but we
// know what it was, rebuild it in the same turn and then send it;
// if a proposal is pending, run it and send. Never deflect with
// "issue the build command yourself".
async function handleSendGameFile(msg, cleanText) {
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  const g = lastGame.get(userId);
  if (g && fs.existsSync(g.path)) {
    await sendTelegramFile('sendDocument', chatId, g.path, g.name,
      `فایل بازی «${escapeHtml(g.title)}» — ${fs.statSync(g.path).size} بایت.`);
    return;
  }
  if (g && g.prompt) {
    await sendHtml(chatId, { text: 'فایل قبلی نیست؛ دوباره می‌سازمش…' });
    const r = await runGameBuild({ kind: 'game-build', userId, chatId, messageId: 0, prompt: g.prompt, genre: g.genre, title: g.title });
    if (!r.ok) await sendHtml(chatId, { text: `ساخته نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  const p = [...pendingActions.values()].find((x) => x.userId === userId
    && (x.kind === 'game-build' || x.kind === 'site-build' || x.kind === 'doc-build'));
  if (p) {
    pendingActions.delete(p.id);
    await executeProposalBuild(p);
    return;
  }
  await sendHtml(chatId, { text: 'هنوز فایل بازی‌ای نساخته‌ام؛ بگو چه بازی‌ای بسازم.' });
}

// ---------------------------------------------------------------------------
// Running tasks with live progress + stop button
// ---------------------------------------------------------------------------

let taskCounter = 0;
const runningTasks = new Map(); // userId -> task { id, chatId, messageId, cancelled }
const aiTasks = new Map(); // userId -> AI answer task { id, chatId, messageId, cancelled, abort }

async function editTaskMessage(task, text, replyMarkup) {
  try {
    const body = { chat_id: task.chatId, message_id: task.messageId, text };
    if (replyMarkup) body.reply_markup = replyMarkup;
    await tg('editMessageText', body);
  } catch (err) {
    console.log('[mini-hermes] edit task message failed:', err.message);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function startScanTask(msg) {
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  if (runningTasks.has(userId)) {
    await tg('sendMessage', { chat_id: chatId, text: 'یک کار در حال اجراست؛ اول آن را با /cancel لغو کن.' });
    return;
  }
  const id = `t${Date.now()}-${++taskCounter}`;
  const task = { id, chatId, userId, cancelled: false, paused: false, messageId: null, lastText: '' };
  runningTasks.set(userId, task);
  await sendAction(chatId, 'typing');
  let sent;
  try {
    sent = await tg('sendMessage', {
      chat_id: chatId,
      text: UI_TEXT.progress('اسکن دیسک', 0, 'در حال شروع…', 0),
      reply_markup: taskControlKeyboard(id, false),
    });
  } catch (err) {
    console.log('[mini-hermes] scan start failed:', err.message);
    runningTasks.delete(userId);
    return;
  }
  task.messageId = sent.message_id;
  task.lastText = UI_TEXT.progress('اسکن دیسک', 0, 'در حال شروع…', 0);
  const scanStartedAt = Date.now();
  const scanElapsed = () => Math.floor((Date.now() - scanStartedAt) / 1000);
  const steps = [
    {
      pct: 20, label: 'خواندن وضعیت دیسک',
      run: () => {
        const d = diskInfo();
        return d.ok ? `دیسک: ${fmtGB(d.free)} آزاد از ${fmtGB(d.total)}` : 'دیسک خوانده نشد';
      },
    },
    {
      pct: 40, label: 'شمردن مهارت‌ها',
      run: () => `مهارت‌ها: ${SKILLS.count} فایل`,
    },
    {
      pct: 60, label: 'بررسی ابزارها',
      run: () => {
        const present = Object.entries(TOOLS).filter(([, v]) => v).map(([k]) => k);
        return present.length ? `ابزارهای حاضر: ${present.join('، ')}` : 'هیچ ابزار مدیایی نصب نیست';
      },
    },
    {
      pct: 80, label: 'خواندن اندازه‌ی فایل‌ها',
      run: () => `اندازه‌ی مهارت‌ها: ${(dirSizeBytes(path.join(__dirname, 'skills'), 10 * 1024 * 1024) / 1024).toFixed(0)} KB`,
    },
    { pct: 100, label: 'جمع‌بندی', run: () => 'اسکن کامل شد' },
  ];
  const results = [];
  for (const step of steps) {
    await sleep(400);
    if (task.cancelled) {
      await editTaskMessage(task, UI_TEXT.cancelled);
      runningTasks.delete(userId);
      return;
    }
    // Paused: wait here until resume (or stop) — the work really stops.
    while (task.paused && !task.cancelled) await sleep(300);
    if (task.cancelled) {
      await editTaskMessage(task, UI_TEXT.cancelled);
      runningTasks.delete(userId);
      return;
    }
    let line = '';
    try { line = step.run(); } catch { line = `${step.label}: خطا`; }
    results.push(line);
    const text = UI_TEXT.progress('اسکن دیسک', step.pct, `${step.label}…`, scanElapsed());
    task.lastText = text;
    await editTaskMessage(task, text, taskControlKeyboard(id, false));
  }
  runningTasks.delete(userId);
  await editTaskMessage(task, `${UI_TEXT.done}\n${results.join('\n')}`, nextStepsKeyboard('scan'));
}

async function handleCancel(msg) {
  const userId = msg.from?.id || 0;
  const task = runningTasks.get(userId) || aiTasks.get(userId);
  if (!task) {
    await tg('sendMessage', { chat_id: msg.chat.id, text: 'هیچ کاری در حال اجرا نیست.' });
    return true;
  }
  task.cancelled = true;
  if (typeof task.abort === 'function') task.abort();
  runningTasks.delete(userId);
  aiTasks.delete(userId);
  await editTaskMessage(task, UI_TEXT.cancelled);
  return true;
}

// v6.4: stop a task by id (Back on a task bar). Mirrors the
// task:<id>:stop branch, except silent mode skips the stopped-line
// edit — navBack edits the same message to the previous view right
// after, so the stopped line would only flash. The caller still
// drops the result (it checks task.cancelled), so nothing is
// delivered from a stopped task.
function cancelTaskById(id, userId, { silent = false } = {}) {
  const task = [...runningTasks.values(), ...aiTasks.values()].find((t) => t.id === id);
  if (!task || task.userId !== userId) return false;
  task.cancelled = true;
  if (typeof task.abort === 'function') { try { task.abort(); } catch { /* ignore */ } }
  if (!silent) editTaskMessage(task, UI_TEXT.cancelled).catch(() => {});
  return true;
}

// ---------------------------------------------------------------------------
// Safe terminal: read-only only. execFile, NO shell, 15s timeout,
// output capped at 4000 chars. Anything else is refused, never executed.
// ---------------------------------------------------------------------------

const MAX_OUTPUT_CHARS = 4000;

async function handleRunCommand(msg, argsText) {
  const chatId = msg.chat.id;
  const tokens = (argsText || '').trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) {
    await tg('sendMessage', { chat_id: chatId, text: 'دستور را بنویس؛ نمونه: /run df -h' });
    return true;
  }
  // command -v <tool> : shell builtin, run via sh -c with a fixed tool name only.
  if (tokens[0] === 'command' && tokens[1] === '-v' && tokens.length === 3
    && ['ffmpeg', 'ffprobe', 'mediainfo'].includes(tokens[2])) {
    const tool = tokens[2];
    const r = spawnSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8', timeout: 15000 });
    const out = (r.stdout || '').trim();
    await tg('sendMessage', {
      chat_id: chatId,
      text: out ? `$ command -v ${tool}\n${out}` : `${tool} نصب نیست.`,
    });
    return true;
  }
  const allowed = [
    { cmd: 'df', args: ['-h'] },
    { cmd: 'du', args: ['-sh', '.'] },
    { cmd: 'du', args: ['-sh', 'skills'] },
    { cmd: 'ls', args: [] },
    { cmd: 'node', args: ['--version'] },
  ];
  const match = allowed.find((r) => r.cmd === tokens[0]
    && JSON.stringify(r.args) === JSON.stringify(tokens.slice(1)));
  if (!match) {
    await tg('sendMessage', {
      chat_id: chatId,
      text: 'این دستور مجاز نیست. فقط دستورهای فقط-خواندنی مجاز است: df -h ، du -sh ، ls ، node --version ، command -v ffmpeg/ffprobe/mediainfo',
    });
    return true;
  }
  const out = await new Promise((resolve) => {
    execFile(match.cmd, match.args, { timeout: 15000, maxBuffer: 1024 * 1024, cwd: __dirname },
      (err, stdout, stderr) => {
        if (err && !stdout && !stderr) resolve(`اجرا نشد: ${err.message}`);
        else resolve(((stdout || '') + (stderr || '')).slice(0, MAX_OUTPUT_CHARS) || '(بدون خروجی)');
      });
  });
  await tg('sendMessage', { chat_id: chatId, text: `$ ${match.cmd} ${match.args.join(' ')}\n${out}` });
  return true;
}

// ---------------------------------------------------------------------------
// Local commands (no AI call)
// ---------------------------------------------------------------------------

function parseCommand(text) {
  const t = text.trim();
  if (!t.startsWith('/')) return null;
  const first = t.split(/\s+/)[0].slice(1);
  const name = first.split('@')[0];
  const args = t.includes(' ') ? t.slice(t.indexOf(' ') + 1).trim() : '';
  return { name, args };
}

async function handleLocalCommand(msg, name, args, opts = {}) {
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  // v3 edit-in-place: when a callback invoked this command, EDIT the
  // same message instead of sending a new one. (Scan keeps its own
  // progress message — it genuinely needs one.)
  const editMessageId = opts.editMessageId || null;
  const send = async (text, replyMarkup) => {
    const isRoot = name === 'new';
    if (editMessageId) {
      if (isRoot) {
        // A fresh chat resets navigation to the glass menu.
        nav.resetToHome(chatId);
        nav.setPanelMessage(chatId, editMessageId);
      } else if (replyMarkup && Array.isArray(replyMarkup.inline_keyboard) && replyMarkup.inline_keyboard.length) {
        // v6.4: a command answer that REPLACES a message is a view —
        // push a snapshot (with its message id) so Back returns to
        // the view it came from instead of skipping it. The snapshot
        // keyboard is Back-guaranteed (safety net over the builders).
        // No keyboard = a transient prompt, not a view — nothing to
        // go back from, so nothing is pushed.
        const markup = nav.ensureBack(replyMarkup);
        nav.pushView(chatId, { kind: 'snapshot', text, replyMarkup: markup, messageId: editMessageId });
        await editHtml(chatId, editMessageId, text, markup);
        return { message_id: editMessageId };
      }
      await editHtml(chatId, editMessageId, text, replyMarkup);
      return { message_id: editMessageId };
    }
    const body = { text, reply_to_message_id: msg.message_id };
    if (replyMarkup) body.reply_markup = replyMarkup;
    const sent = await sendHtml(chatId, body);
    if (isRoot && sent && sent.message_id) {
      nav.resetToHome(chatId);
      nav.setPanelMessage(chatId, sent.message_id);
    }
    return sent;
  };
  switch (name) {
    case 'start':
      // Welcome card, never a chat ramble — and never a pending
      // submenu/prompt: /start always resets to home (v4.1).
      clearPendingPrompts(userId);
      nav.resetToHome(chatId);
      const started = await sendHtml(chatId, {
        text: UI_TEXT.welcomeCollapsed,
        reply_markup: welcomeKeyboard(false),
        reply_to_message_id: msg.message_id,
      });
      if (started && started.message_id) nav.setPanelMessage(chatId, started.message_id);
      return true;
    case 'help':
      await send(helpText(), helpKeyboard());
      return true;
    case 'disk':
      await send(diskText(), nextStepsKeyboard('disk'));
      return true;
    case 'clean': {
      const r = await backup.cleanCache();
      const text = r.ok
        ? `<b>▤ پاک‌سازی کش:</b>\nآزاد شد: <code>${(r.freedBytes / 1024).toFixed(1)} KB</code> (${r.freedBytes} بایت)\nفایل‌های پاک‌شده: <code>${r.files}</code>${r.files ? '\n' + r.removed.slice(0, 10).map((f) => `• ${path.basename(f.file)} — ${(f.bytes / 1024).toFixed(1)} KB`).join('\n') : '\nچیزی برای پاک کردن نبود.'}\nحافظه‌ی ماندگار و رازها دست نخورده‌اند.`
        : `پاک‌سازی نشد: ${r.error || 'خطا'}`;
      await send(text, nextStepsKeyboard('disk'));
      return true;
    }
    case 'cleanup':
      // v6.4: /cleanup — the cleanup-files skill lists bot-made /
      // downloaded files (real sizes from disk) and the list message
      // carries the per-item delete buttons (cleanupListKeyboard).
      await runSkillWithStatus(chatId, userId, { name: 'cleanup-files' }, '');
      return true;
    case 'status':
      await send(statusText(), nextStepsKeyboard('status'));
      return true;
    case 'limits':
      await send(limitsText(), nextStepsKeyboard('limits'));
      return true;
    case 'memory':
      await send(memoryText(chatId, userId), nextStepsKeyboard('memory'));
      return true;
    case 'gif': {
      // /gif [text] — reply to a photo/video to use it, else wait for media.
      const replied = msg.reply_to_message;
      const repliedFile = replied && (replied.photo || replied.document || replied.video);
      if (repliedFile) {
        await handleFileMessage({ ...replied, chat: msg.chat, from: msg.from }, args, { forceGif: true });
        return true;
      }
      pendingGif.set(userId, { text: args || '' });
      await send(UI_TEXT.gifNeedMedia);
      return true;
    }
    case 'cancel':
      return handleCancel(msg);
    case 'model': {
      const wanted = (args || '').trim().split(/\s+/)[0] || '';
      if (wanted) {
        const known = UI_TEXT.models.some((m) => m.id === wanted) || wanted === GEMINI_MODEL;
        if (!known) {
          await send(`مدل ${wanted} را نمی‌شناسم. مدل‌های موجود: ${UI_TEXT.models.map((m) => m.id).join('، ')}`, modelPickerKeyboard(userModel(userId)));
          return true;
        }
        setUserModel(userId, wanted);
        await send(modelPickerText(wanted), modelPickerKeyboard(wanted));
        return true;
      }
      await send(modelPickerText(userModel(userId)), modelPickerKeyboard(userModel(userId)));
      return true;
    }
    case 'new': {
      clearUserContext(userId);
      lastFile.delete(userId);
      lastGame.delete(userId);
      for (const key of [...lastMovieSearch.keys()]) if (key.endsWith(`:${userId}`)) lastMovieSearch.delete(key);
      pendingGif.delete(userId);
      await send(UI_TEXT.newChatDone, mainMenuKeyboard());
      return true;
    }
    case 'access': {
      // Owner-only, group-only: list grants + revoke buttons.
      if (msg.chat.type !== 'group' && msg.chat.type !== 'supergroup') {
        await send('دسترسی‌های گروه فقط در گروه معنا دارند.');
        return true;
      }
      if (msg.from?.id !== OWNER_ID) {
        await send('فقط مالک ربات می‌تواند دسترسی‌ها را ببیند.');
        return true;
      }
      const entries = Object.entries(persistentMemory.grants || {})
        .filter(([k]) => k.startsWith(`${chatId}:`));
      if (!entries.length) {
        await send('هیچ دسترسی‌ای در این گروه داده نشده.');
        return true;
      }
      const lines = ['دسترسی‌های این گروه:'];
      const rows = [];
      for (const [key, g] of entries) {
        const uid = key.split(':')[1];
        const until = g.until ? new Date(g.until).toLocaleString('fa-IR') : 'نامحدود';
        lines.push(`• کاربر ${uid} — ${g.scopes.join('، ')} — تا ${until}`);
        rows.push([{ text: `لغو دسترسی ${uid}`, callback_data: `grant:revoke:${key}` }]);
      }
      await send(lines.join('\n'), nav.ensureBack({ inline_keyboard: rows }));
      return true;
    }
    case 'scan':
      await startScanTask(msg);
      return true;
    case 'readiness': {
      // v6.1: per-capability readiness (same check as the startup log
      // and the game-proposal gate) — the user can inspect it.
      const r = await getReadiness();
      await sendHtml(chatId, { text: `<b>◈ آمادگی ابزارها:</b>\n${escapeHtml(readiness.formatReadiness(r))}` });
      return true;
    }
    case 'selftest':
      // v6.4 JUDGMENT: self-diagnostics + live disk guard (the Altare
      // lesson). Runs with the live Thinking status + real Stop button,
      // same as a tapped skill; the skill formats its own output.
      await runSkillWithStatus(chatId, userId, { name: 'self-diagnostics' }, '');
      return true;
    case 'clear-memory':
      await createConfirm(msg, 'clear-memory');
      return true;
    case 'run':
      return handleRunCommand(msg, args);
    case 'secrets': {
      // Labels only, never values — and DM-only.
      if (msg.chat.type !== 'private') {
        await send(UI_TEXT.secretsDmOnly);
        return true;
      }
      const labels = dmCredentials.listLabels().labels || [];
      await send(labels.length
        ? `کلیدهای ذخیره‌شده:\n${labels.map((l) => `• ${l}`).join('\n')}`
        : 'هیچ کلیدی ذخیره نشده.');
      return true;
    }
    case 'secret': {
      // One named secret back — DM-only, allowlist-only (caller is gated).
      if (msg.chat.type !== 'private') {
        await send(UI_TEXT.secretsDmOnly);
        return true;
      }
      const label = (args || '').trim().split(/\s+/)[0] || '';
      if (!label) {
        await send('نام کلید را بنویس؛ نمونه: /secret gemini');
        return true;
      }
      const got = dmCredentials.getSecret(label);
      if (!got.ok) {
        await send(`کلیدی با نام ${label} ذخیره نشده.`);
        return true;
      }
      await send(`کلید ${label}:\n${got.value}`);
      return true;
    }
    case 'addkey': {
      // Guided credential intake (shared module, DM-only). No label →
      // show the known labels; with a label → prompt for the value;
      // the next private message IS the value (handleTrigger intake
      // capture) and storing it still needs the تایید card.
      if (msg.chat.type !== 'private') {
        await send(UI_TEXT.secretsDmOnly);
        return true;
      }
      const label = (args || '').trim().split(/\s+/)[0] || '';
      if (!label) {
        await send(dmCredentials.knownLabelsText());
        return true;
      }
      const begun = dmCredentials.beginIntake(userId, label);
      await send(begun.ok ? begun.prompt : (begun.error || 'نشد.'));
      return true;
    }
    case 'search':
      await handleLiveSearch(chatId, userId, args, editMessageId);
      return true;
    case 'weather':
      await handleLiveWeather(chatId, userId, args || 'تهران', editMessageId);
      return true;
    case 'dollar':
      await handleLiveDollar(chatId, userId, editMessageId);
      return true;
    case 'news':
      await handleLiveNews(chatId, userId, args, editMessageId);
      return true;
    case 'browse':
      await startBrowserSession(chatId, userId, args);
      return true;
    case 'login':
      await startLoginFlow(chatId, userId, args);
      return true;
    case 'stream':
      await handleStreamCommand(chatId, userId, args, msg);
      return true;
    case 'research':
      await handleResearch(chatId, userId, args);
      return true;
    case 'drug':
      await handleDrug(chatId, userId, args);
      return true;
    case 'movie':
      await handleMovie(chatId, userId, args);
      return true;
    case 'scores':
      await handleScores(chatId, userId, args);
      return true;
    case 'radio':
      await handleRadio(chatId, userId, args);
      return true;
    case 'music':
      await handleMusic(chatId, userId, args);
      return true;
    case 'doc':
      await handleDocCommand(chatId, userId, args);
      return true;
    case 'game':
      await handleGameCommand(chatId, userId, args);
      return true;
    case 'site':
      await handleSiteCommand(chatId, userId, args);
      return true;
    case 'bot':
      await handleBotCommand(chatId, userId, args);
      return true;
    case 'userbot':
      await handleUserbotCommand(chatId, userId, args);
      return true;
    case 'mcp':
      await handleMcpCommand(chatId, userId, args);
      return true;
    case 'readpage':
      await handleReadPageCommand(chatId, userId, args);
      return true;
    case 'config':
      await handleConfigCommand(chatId, userId, args);
      return true;
    case 'arxiv':
      await handleArxivCommand(chatId, userId, args);
      return true;
    case 'pubmed':
      await handlePubMedCommand(chatId, userId, args);
      return true;
    case 'download':
      await handleDownloadCommand(chatId, userId, args);
      return true;
    case 'image':
      await handleImageCommand(chatId, userId, args);
      return true;
    case 'remind':
      await handleRemindCommand(chatId, userId, args);
      return true;
    case 'reminders':
      await handleRemindersCommand(chatId, userId);
      return true;
    case 'cancelremind':
      await handleCancelRemindCommand(chatId, userId, args);
      return true;
    case 'note':
      await handleNoteCommand(chatId, userId, args);
      return true;
    case 'notes':
      await handleNotesCommand(chatId, userId);
      return true;
    case 'watch':
      await handleWatchCommand(chatId, userId, args);
      return true;
    case 'watchers':
      await handleWatchersCommand(chatId, userId);
      return true;
    case 'unwatch':
      await handleUnwatchCommand(chatId, userId, args);
      return true;
    case 'watchlist':
      await handleWatchlistCommand(chatId, userId, args);
      return true;
    case 'date':
      await handleDateCommand(chatId, userId, args);
      return true;
    case 'place':
      await handlePlaceCommand(chatId, userId, args);
      return true;
    case 'speak':
      await handleSpeakCommand(chatId, userId, args);
      return true;
    case 'apitap':
      await handleApitapCommand(chatId, userId, args);
      return true;
    case 'whois':
      await handleWhoisCommand(chatId, userId, args);
      return true;
    case 'skills': {
      // v4: honest coverage — wired skills run for real, the rest are
      // named as missing instead of pretending to work.
      const cov = skillsMod.listSkills();
      const wired = cov.skills.filter((s) => s.status === 'wired');
      const missing = cov.skills.filter((s) => s.status !== 'wired');
      const lines = [`<b>◈ مهارت‌ها: ${wired.length} تا از ${cov.total} تا واقعاً وصل و قابل‌اجرا هستند.</b>`];
      lines.push(`وصل‌شده‌ها: ${wired.slice(0, 20).map((s) => s.name).join('، ')}${wired.length > 20 ? ` و ${wired.length - 20} تای دیگر…` : ''}`);
      if (missing.length) lines.push(`هنوز وصل نیستند (${missing.length}): ${missing.slice(0, 15).map((s) => s.name).join('، ')}${missing.length > 15 ? '…' : ''} — برای هر کدام «/skill نام‌مهارت» را بزن تا دلیلش را بگویم.`);
      lines.push('اجرا: «/skill <نام‌مهارت> <متن>» — مثلاً «/skill weather تهران».');
      await sendHtml(chatId, { text: lines.join('\n') });
      return true;
    }
    case 'jellykit': {
      // v6.2: JellyKit tools — list categories, or run one tool.
      // File tools use the DM working file (lastFile); text tools use
      // the rest of the command line as input.
      const jkParts = (args || '').trim().split(/\s+/).filter(Boolean);
      if (!jkParts.length) {
        await sendHtml(chatId, { text: jellykit.jellykitCategoriesText() });
        return true;
      }
      const jkToolName = jkParts[0];
      const jkRest = jkParts.slice(1).join(' ');
      const jkFile = lastFile.get(userId);
      const jkResult = await jellykit.runJellykitTool(jkToolName, { text: jkRest, file: jkFile ? jkFile.path : undefined }, { userId, chatId });
      if (!jkResult.ok) {
        await sendHtml(chatId, { text: jkResult.notWired ? jkResult.error : 'جلی‌کیت: ' + (jkResult.error || 'انجام نشد.') });
        return true;
      }
      if (jkResult.kind === 'file' && jkResult.out) {
        await sendTelegramFile('sendDocument', chatId, jkResult.out, path.basename(jkResult.out), jkResult.detailFa || undefined);
      } else {
        await sendHtml(chatId, { text: jkResult.output || jkResult.detailFa || 'انجام شد.' });
      }
      return true;
    }
    case 'skill': {
      // v4: run a wired skill for real; a missing one says so exactly.
      // v6.3 live status (umbrella order 2026-12-02 00:12): every skill
      // run shows a Thinking status with a real Stop button and edits
      // that same message in place with the result — via runSkillLive.
      const parts = (args || '').trim().split(/\s+/).filter(Boolean);
      if (!parts.length) {
        await sendHtml(chatId, { text: 'نام مهارت را بگو؛ مثلاً «/skill weather تهران». لیست کامل با /skills.' });
        return true;
      }
      const name = parts[0];
      const skillArgs = parts.slice(1).join(' ');
      // runSkill reads named fields (query/text/...) — a bare string
      // would fall back to defaults, so pass the text as both.
      const live = await runSkillLive(chatId, userId, name, skillArgs ? { query: skillArgs, text: skillArgs } : {});
      if (!live || live.cancelled) return true;
      const { r, statusMsg } = live;
      const finish = async (text) => {
        if (statusMsg) await editHtml(chatId, statusMsg, text);
        else await sendHtml(chatId, { text });
      };
      if (r.needsApproval) {
        // temp-approval proposal (user 2026-12-02 00:20): propose()
        // returns ok:true + needsApproval, so it is checked BEFORE
        // the !r.ok branch. The confirmed re-run carries the exact
        // executeArgs merged with approved:true + approvalId, so the
        // dispatch's isApproved path fires and the record is consumed
        // once — no second confirmation round.
        const kind = r.confirmKind || (r.path ? 'file-delete' : 'skill-confirm');
        const detail = r.confirmDetail || r.path || r.proposalText || '';
        await finish('در انتظار تایید — کارت تایید پایین را ببین.');
        await createConfirm(msg, kind, detail, { skillName: name, skillArgs: { ...(r.executeArgs || {}), approved: true } });
        return true;
      }
      if (!r.ok) {
        if (r.needsConfirm) {
          // Approval gate (user 2026-12-02 00:20): ANY skill that needs
          // confirmation gets a تایید/لغو card — the gate is the same
          // everywhere, never name-locked to one skill. The kind comes
          // from the skill (r.confirmKind); a path means file-delete;
          // anything else re-runs the recorded skill with confirmed:true
          // on yes ('skill-confirm' executor in the confirm branch).
          const kind = r.confirmKind || (r.path ? 'file-delete' : 'skill-confirm');
          const detail = r.confirmDetail || r.path || r.error || '';
          await finish('در انتظار تایید — کارت تایید پایین را ببین.');
          // Prefer the skill's exact re-run args (r.confirmArgs): a
          // multi-action skill loses its action on a bare query/text
          // re-run, so the تایید would execute the wrong action.
          await createConfirm(msg, kind, detail, { skillName: name, skillArgs: r.confirmArgs || (skillArgs ? { query: skillArgs, text: skillArgs } : {}) });
          return true;
        }
        if (r.missing) {
          await finish(`مهارت «${escapeHtml(name)}» هنوز وصل نیست: ${escapeHtml(r.error || '')}`);
        } else {
          await finish(`مهارت «${escapeHtml(name)}» خطا داد: ${escapeHtml(r.error || '')}`);
        }
        return true;
      }
      // Core bar (user 2026-12-01): a skill that produced a file DELIVERS
      // the file — never just announces it as JSON text. Same pattern as
      // the /jellykit file branch above. r.out is only trusted when the
      // file really exists on disk: text results (e.g. SRT strings in
      // `out`) fail the existsSync check and fall through to text,
      // unchanged.
      if (typeof r.out === 'string' && fs.existsSync(r.out)) {
        const ext = (r.out.split('.').pop() || '').toLowerCase();
        const method = ext === 'jpg' || ext === 'jpeg' || ext === 'png' ? 'sendPhoto'
          : ext === 'mp4' || ext === 'mov' ? 'sendVideo'
          : ext === 'mp3' ? 'sendAudio' : 'sendDocument';
        // Honesty rule (user 2026-12-02 00:08): the caption carries the
        // verification evidence — the file was checked on disk and its
        // exact byte size — never just a bare "done".
        const verifiedPart = r.verified && typeof r.verified.bytes === 'number'
          ? ` · ${r.verified.bytes.toLocaleString('en-US')} بایت تاییدشده روی دیسک` : '';
        const caption = r.title ? `${r.title}${r.year ? ` (${r.year})` : ''} — ${r.source || name}${verifiedPart}` : undefined;
        await sendTelegramFile(method, chatId, r.out, path.basename(r.out), caption);
        if (statusMsg) await editHtml(chatId, statusMsg, escapeHtml(caption || `${name}: فایل فرستاده شد.`));
        return true;
      }
      await finish(`${escapeHtml(name)}: ${escapeHtml(r.output || JSON.stringify(r))}`);
      return true;
    }
    default:
      return false; // unknown command: the caller answers deterministically, never the AI
  }
}

// ---------------------------------------------------------------------------
// v3 handlers — live tools, browser sessions, login flows, stream,
// research / medical / cinema / sports / radio / music, docs, games, dev.
// Every answer from a live tool is stamped with source + fetch time
// (freshness rule); every failure is said plainly, never invented.
// ---------------------------------------------------------------------------

async function answerWith(chatId, text, editMessageId, replyMarkup) {
  if (editMessageId) {
    // v6.4: a live answer REPLACES the panel message, so it is a view
    // — it gets a Back row and a snapshot push, like command answers.
    // Terminal error answers carry no keyboard at all; they get a
    // Back-only row, otherwise the panel message strands the user
    // with no buttons and no way back.
    const markup = replyMarkup && Array.isArray(replyMarkup.inline_keyboard) && replyMarkup.inline_keyboard.length
      ? nav.ensureBack(replyMarkup)
      : { inline_keyboard: nav.backRow() };
    nav.pushView(chatId, { kind: 'snapshot', text, replyMarkup: markup, messageId: editMessageId });
    await editHtml(chatId, editMessageId, text, markup);
    return;
  }
  await sendHtml(chatId, { text, reply_markup: replyMarkup });
}

// --- Live answers ----------------------------------------------------------

async function handleLiveSearch(chatId, userId, query, editMessageId) {
  const q = (query || '').trim();
  if (!q) { await answerWith(chatId, 'چه چیزی را جست‌وجو کنم؟', editMessageId); return; }
  const r = await live.searchWeb(q);
  if (!r.ok || !r.results || !r.results.length) {
    await answerWith(chatId, UI_TEXT.searchFailed, editMessageId);
    return;
  }
  const lines = [`<b>◉ جست‌وجو:</b> ${escapeHtml(q)}`];
  for (const res of r.results.slice(0, 5)) {
    lines.push(`• <b>${escapeHtml(res.title || '')}</b>${res.snippet ? `\n  ${escapeHtml(res.snippet)}` : ''}\n  ${escapeHtml(res.url || '')}`);
  }
  lines.push(`\nمنبع: ${escapeHtml(r.source)} — ${live.tehranNow()}`);
  await answerWith(chatId, lines.join('\n'), editMessageId, contextualKeyboard({ text: lines.join('\n'), userText: q }));
}

// v4 self-healing for live tools: one retry on any failure (the tools
// are idempotent GETs), then the specific error — never a bare error.
async function liveWithRetry(fn) {
  const r = await heal.withRetry(async () => {
    const v = await fn();
    if (!v.ok) throw new Error(v.error || 'live failed');
    return v;
  }, { retries: 1, backoffMs: 800, retryOn: () => true });
  return r.ok ? r.value : { ok: false, error: (r.error && r.error.message) || 'سرویس زنده جواب نداد.' };
}

// v4 — live price of ANY currency (button asks first, free text too).
async function handleLiveCurrency(chatId, userId, query, editMessageId) {
  // The query may be a full sentence ("قیمت یورو چنده؟") — extract the
  // currency word/code first; resolveCurrency does not parse sentences.
  const resolved = currency.resolveCurrency(query)
    || String(query).split(/\s+/).map((w) => currency.resolveCurrency(w.replace(/[؟?.,!]+$/g, ''))).find(Boolean);
  const q = resolved ? resolved.code : query;
  const r = await liveWithRetry(() => currency.getCurrencyRate(q));
  if (!r.ok) {
    await answerWith(chatId, `قیمت ارز خوانده نشد: ${escapeHtml(r.error || '')}`, editMessageId);
    return;
  }
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const lines = [`<b>◈ قیمت ${escapeHtml(r.nameFa || r.code)} (${escapeHtml(r.code)}):</b>`];
  if (r.code === 'USD') {
    lines.push(`قیمت: <code>${fmt(r.rateVsIRR / 10)} تومان</code> (<code>${fmt(r.rateVsIRR)} ریال</code>)`);
    if (r.dateJalali) lines.push(`تاریخ: <code>${escapeHtml(r.dateJalali)}</code>`);
  } else if (r.code === 'IRR') {
    lines.push(`۱ دلار: <code>${fmt(r.usdToIrr / 10)} تومان</code> (<code>${fmt(r.usdToIrr)} ریال</code>)`);
    lines.push(`۱ تومان: <code>۱۰ ریال</code>`);
  } else {
    lines.push(`۱ ${escapeHtml(r.code)} = <code>${fmt(Math.round(r.rateVsIRR / 10))} تومان</code> (<code>${fmt(Math.round(r.rateVsIRR))} ریال</code>)`);
    lines.push(`۱ دلار = <code>${Number(r.rateVsUSD).toFixed(4)} ${escapeHtml(r.code)}</code>`);
    if (r.computed) lines.push(`<i>نرخ ریالی محاسبه‌شده از قیمت دلار است، نه قیمت مستقیم بازار.</i>`);
  }
  lines.push(`\nمنبع: ${escapeHtml(r.source)} — ${live.tehranNow()}`);
  await answerWith(chatId, lines.join('\n'), editMessageId, contextualKeyboard({ text: lines.join('\n'), userText: query }));
}

async function handleLiveWeather(chatId, userId, city, editMessageId) {
  const r = await liveWithRetry(() => live.getWeather(city || 'تهران'));
  if (!r.ok) {
    await answerWith(chatId, `آب‌وهوا خوانده نشد: ${escapeHtml(r.error || '')}`, editMessageId);
    return;
  }
  const lines = [
    `<b>☁ آب‌وهوای ${escapeHtml(r.city)}${r.country ? `، ${escapeHtml(r.country)}` : ''}:</b>`,
    `دما: <code>${r.temperature}°C</code> — ${escapeHtml(r.description || '')}`,
    `رطوبت: <code>${r.humidity}٪</code> — باد: <code>${r.windKmh} km/h</code>`,
    `\nمنبع: Open-Meteo — ${live.tehranNow()}`,
  ];
  await answerWith(chatId, lines.join('\n'), editMessageId, contextualKeyboard({ text: lines.join('\n'), userText: city }));
}

async function handleLiveDollar(chatId, userId, editMessageId) {
  const r = await liveWithRetry(() => live.getDollarPrice());
  if (!r.ok) {
    await answerWith(chatId, `قیمت دلار خوانده نشد: ${escapeHtml(r.error || '')}`, editMessageId);
    return;
  }
  const lines = [
    '<b>◈ قیمت دلار (بازار آزاد تهران):</b>',
    `قیمت: <code>${r.priceToman.toLocaleString('en-US')} تومان</code> (<code>${r.priceRial.toLocaleString('en-US')} ریال</code>)`,
    `باز: <code>${r.openRial.toLocaleString('en-US')}</code> — کمترین: <code>${r.lowRial.toLocaleString('en-US')}</code> — بیشترین: <code>${r.highRial.toLocaleString('en-US')}</code>`,
    `تغییر: <code>${r.changeRial.toLocaleString('en-US')}</code> (${escapeHtml(r.changePct || '')})`,
    `تاریخ: <code>${escapeHtml(r.dateGregorian || '')}</code> (${escapeHtml(r.dateJalali || '')})`,
    `\nمنبع: TGJU — ${live.tehranNow()}`,
  ];
  await answerWith(chatId, lines.join('\n'), editMessageId, contextualKeyboard({ text: lines.join('\n'), userText: 'دلار' }));
}

// v4.1 — live gold price (TGJU). "طلا چنده" used to reach the AI, which
// said "دارم چک می‌کنم" and never delivered a price; now it is a real
// tool like the dollar price. The Emami coin has no answering TGJU
// endpoint (all variants 500 from the codespace network) — when it
// does not answer the reply says so plainly instead of guessing.
async function handleLiveGold(chatId, userId, editMessageId) {
  const r = await liveWithRetry(() => live.getGoldPrice());
  if (!r.ok) {
    await answerWith(chatId, `قیمت طلا خوانده نشد: ${escapeHtml(r.error || '')}`, editMessageId);
    return;
  }
  const lines = [
    '<b>✦ قیمت طلا:</b>',
    `گرم طلای ۱۸ عیار: <code>${r.gram18Toman.toLocaleString('en-US')} تومان</code> (<code>${r.gram18Rial.toLocaleString('en-US')} ریال</code>)`,
  ];
  if (r.sekkehToman) lines.push(`سکه‌ی امامی: <code>${r.sekkehToman.toLocaleString('en-US')} تومان</code>`);
  else lines.push(`سکه‌ی امامی: ${escapeHtml(r.sekkehError || 'خوانده نشد')}`);
  lines.push(`باز: <code>${r.openRial.toLocaleString('en-US')}</code> — کمترین: <code>${r.lowRial.toLocaleString('en-US')}</code> — بیشترین: <code>${r.highRial.toLocaleString('en-US')}</code>`);
  lines.push(`تغییر: <code>${r.changeRial.toLocaleString('en-US')}</code> (${escapeHtml(r.changePct || '')})`);
  lines.push(`تاریخ: <code>${escapeHtml(r.dateGregorian || '')}</code> (${escapeHtml(r.dateJalali || '')})`);
  lines.push(`\nمنبع: TGJU — ${live.tehranNow()}`);
  await answerWith(chatId, lines.join('\n'), editMessageId, contextualKeyboard({ text: lines.join('\n'), userText: 'طلا' }));
}

async function handleLiveNews(chatId, userId, topic, editMessageId) {
  const r = await live.searchNews(topic || 'ایران');
  if (!r.ok || !r.results || !r.results.length) {
    await answerWith(chatId, UI_TEXT.searchFailed, editMessageId);
    return;
  }
  const lines = [`<b>✦ اخبار${topic ? ` — ${escapeHtml(topic)}` : ''}:</b>`];
  for (const res of r.results.slice(0, 5)) {
    lines.push(`• <b>${escapeHtml(res.title || '')}</b>${res.snippet ? `\n  ${escapeHtml(res.snippet)}` : ''}\n  ${escapeHtml(res.url || '')}`);
  }
  lines.push(`\nمنبع: ${escapeHtml(r.source)} — ${live.tehranNow()}`);
  await answerWith(chatId, lines.join('\n'), editMessageId, contextualKeyboard({ text: lines.join('\n'), userText: topic }));
}

// --- Knowledge answers -----------------------------------------------------

async function handleResearch(chatId, userId, query) {
  const q = (query || '').trim();
  if (!q) { await sendHtml(chatId, { text: 'موضوع مقاله یا کتاب را بنویس؛ مثلاً «/research یادگیری ماشین».' }); return; }
  const r = await knowledge.searchPapers(q);
  if (!r.ok || !r.papers || !r.papers.length) {
    await sendHtml(chatId, { text: `مقاله‌ای پیدا نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  const lines = [`<b>✦ پژوهش — ${escapeHtml(q)}:</b>`];
  for (const p of r.papers.slice(0, 5)) {
    lines.push(`• <b>${escapeHtml(p.title || '')}</b>\n  ${escapeHtml((p.authors || []).join('، '))}${p.year ? ` — ${p.year}` : ''} — ${escapeHtml(p.source || r.source)}${p.url ? `\n  ${escapeHtml(p.url)}` : ''}`);
  }
  lines.push(`\nمنبع: ${escapeHtml(r.source)} — ${live.tehranNow()}`);
  lines.push('مقاله‌ی پی‌وال‌دار را نمی‌دهم؛ فقط چکیده + لینک رسمی. اگر دانشگاهت دسترسی دارد، با همان وارد شو.');
  await sendHtml(chatId, { text: lines.join('\n') });
}

async function handleDrug(chatId, userId, name) {
  const q = (name || '').trim();
  if (!q) { await sendHtml(chatId, { text: 'نام دارو را بنویس؛ مثلاً «/drug metformin».' }); return; }
  const r = await knowledge.lookupDrug(q);
  if (!r.ok) {
    await sendHtml(chatId, { text: `دارو پیدا نشد: ${escapeHtml(r.error || '')}\n${UI_TEXT.medicalDisclaimer}` });
    return;
  }
  const lines = [
    `<b>✚ دارو — ${escapeHtml(r.brand || r.generic || q)}:</b>`,
    r.generic ? `نام ژنریک: ${escapeHtml(r.generic)}` : '',
    r.purpose ? `کاربرد: ${escapeHtml(r.purpose)}` : '',
    r.indications ? `مصرف: ${escapeHtml(r.indications.slice(0, 500))}` : '',
    r.dosageForms && r.dosageForms.length ? `شکل دارویی: ${escapeHtml(r.dosageForms.join('، '))}` : '',
    r.warnings ? `هشدار: ${escapeHtml(r.warnings.slice(0, 500))}` : '',
    r.askDoctor ? `با پزشک مشورت کن اگر: ${escapeHtml(r.askDoctor.slice(0, 300))}` : '',
    `\nمنبع: openFDA — ${live.tehranNow()}`,
    UI_TEXT.medicalDisclaimer,
  ].filter(Boolean);
  await sendHtml(chatId, { text: lines.join('\n') });
}

function movieContextKey(chatId, userId) { return `${chatId}:${userId}`; }

async function sendMovieResults(chatId, query, results, note) {
  const lines = [`<b>▣ سینما — ${escapeHtml(query)}${note ? ` — ${escapeHtml(note)}` : ''}:</b>`];
  for (const m of results.slice(0, 5)) {
    lines.push(`• <b>${escapeHtml(m.title || '')}</b>${m.year ? ` (${m.year})` : ''}${m.rating != null ? ` — ★ ${m.rating} (${m.votes} رای)` : ''}${m.directors && m.directors.length ? ` — کارگردان: ${escapeHtml(m.directors.join('، '))}` : ''}${m.overview ? `\n  ${escapeHtml(m.overview.slice(0, 300))}` : ''}`);
  }
  lines.push(`\nمنبع: TMDB — ${live.tehranNow()}`);
  await sendHtml(chatId, { text: lines.join('\n') });
}

async function sendMovieDetails(chatId, d) {
  const lines = [`<b>▣ ${escapeHtml(d.title || '')}</b>${d.year ? ` (${d.year})` : ''}`];
  if (d.originalTitle && d.originalTitle !== d.title) lines.push(`نام اصلی: ${escapeHtml(d.originalTitle)}`);
  if (d.rating != null) lines.push(`امتیاز: ★ ${d.rating} (${d.votes} رای)`);
  if (d.runtime) lines.push(`مدت: ${d.runtime} دقیقه`);
  if (d.genres && d.genres.length) lines.push(`ژانر: ${escapeHtml(d.genres.join('، '))}`);
  if (d.directors && d.directors.length) lines.push(`کارگردان: ${escapeHtml(d.directors.join('، '))}`);
  if (d.cast && d.cast.length) lines.push(`بازیگران: ${escapeHtml(d.cast.join('، '))}`);
  if (d.overview) lines.push(`\n${escapeHtml(d.overview.slice(0, 600))}`);
  lines.push(`\nمنبع: TMDB — ${live.tehranNow()}`);
  await sendHtml(chatId, { text: lines.join('\n') });
}

// v6.1 — a follow-up that refines the last movie search refines the
// STORED results, never a fresh search for the literal words.
// Returns true when the message was a refinement (handled), false
// when there is no context or the text is not a refinement at all
// (the caller then falls through to the normal handling).
async function applyMovieRefinement(chatId, userId, text) {
  const key = movieContextKey(chatId, userId);
  const ctx = lastMovieSearch.get(key);
  if (!ctx || !ctx.results || !ctx.results.length) return false;
  const ref = movies.parseRefinement(text);
  if (!ref) return false;

  if (ref.kind === 'iranian') {
    let filtered = ctx.results.filter((r) => (r.originalLanguage || '') === 'fa');
    if (!filtered.length) {
      // Nothing Iranian on the stored page: re-search the ORIGINAL
      // query wider and filter there — still no fresh literal search.
      const r = await knowledge.tmdbSearchMovie(ctx.query, undefined, { limit: 20 });
      filtered = (r.ok && r.results ? r.results : []).filter((x) => (x.originalLanguage || '') === 'fa');
    }
    if (filtered.length) {
      ctx.results = filtered;
      await sendMovieResults(chatId, ctx.query, filtered, 'فقط ایرانی‌ها');
    } else {
      await sendHtml(chatId, { text: `تو نتایج «${escapeHtml(ctx.query)}» فیلم ایرانی پیدا نشد.` });
    }
    return true;
  }

  if (ref.kind === 'year') {
    const label = ref.jalali ? `سال ${ref.jalali} (${ref.year} میلادی)` : `سال ${ref.year}`;
    let filtered = ctx.results.filter((r) => String(r.year || '') === String(ref.year));
    if (!filtered.length) {
      // No match on the stored page: re-search the ORIGINAL query
      // with the year filter (TMDB year= takes the Gregorian year).
      const r = await knowledge.tmdbSearchMovie(ctx.query, undefined, { limit: 20, year: ref.year });
      filtered = (r.ok && r.results) ? r.results : [];
    }
    if (filtered.length) {
      ctx.results = filtered;
      await sendMovieResults(chatId, ctx.query, filtered, label);
    } else {
      await sendHtml(chatId, { text: `فیلمی از «${escapeHtml(ctx.query)}» برای ${label} پیدا نشد.` });
    }
    return true;
  }

  if (ref.kind === 'pick') {
    const item = ctx.results[ref.index];
    if (!item) {
      await sendHtml(chatId, { text: 'اون مورد تو لیست نیست؛ شماره‌اش رو بگو (اولی، دومی، …).' });
      return true;
    }
    const d = await knowledge.tmdbDetails('movie', item.id);
    if (d.ok) await sendMovieDetails(chatId, d);
    else await sendMovieResults(chatId, ctx.query, [item], '');
    return true;
  }

  if (ref.kind === 'director') {
    // Credits come back in Latin while the user types Persian — resolve
    // the name through TMDB person search first when the direct match
    // fails ("کیارستمی" -> "Abbas Kiarostami"). Details are fetched
    // once per item and tried against both name forms.
    const details = [];
    for (const item of ctx.results.slice(0, 5)) {
      const d = await knowledge.tmdbDetails('movie', item.id);
      if (d.ok) details.push({ item, d });
    }
    let matches = details
      .filter(({ d }) => movies.matchDirector(d, ref.name))
      .map(({ item, d }) => ({ ...item, directors: d.directors }));
    if (!matches.length) {
      const person = await knowledge.tmdbSearchPerson(ref.name);
      const latinName = (person.ok && person.results && person.results[0]) ? person.results[0].name : null;
      if (latinName) {
        matches = details
          .filter(({ d }) => movies.matchDirector(d, latinName))
          .map(({ item, d }) => ({ ...item, directors: d.directors }));
      }
    }
    if (matches.length) {
      ctx.results = matches;
      await sendMovieResults(chatId, ctx.query, matches, `کارگردان: ${ref.name}`);
    } else {
      await sendHtml(chatId, { text: `تو نتایج «${escapeHtml(ctx.query)}» فیلمی با کارگردانی «${escapeHtml(ref.name)}» پیدا نشد.` });
    }
    return true;
  }
  return false;
}

// The specific question that replaces a bare give-up answer while a
// context is active (task A): it names the context + the user's words.
function specificQuestionFor(userId, chatId, userText) {
  const ctx = lastMovieSearch.get(movieContextKey(chatId, userId));
  if (ctx && ctx.query) return movies.specificQuestion(userText, { kind: 'movie', label: ctx.query });
  const f = lastFile.get(userId);
  if (f && f.name) return movies.specificQuestion(userText, { kind: 'file', label: f.name });
  return null;
}

async function handleMovie(chatId, userId, query) {
  const q = (query || '').trim();
  if (!q) { await sendHtml(chatId, { text: 'نام فیلم یا سریال را بنویس؛ مثلاً «/movie Inception».' }); return; }
  if (/ترند|trending/i.test(q)) {
    const r = await knowledge.tmdbTrending();
    if (!r.ok || !r.results || !r.results.length) {
      await sendHtml(chatId, { text: `ترند خوانده نشد: ${escapeHtml(r.error || '')}` });
      return;
    }
    const lines = ['<b>▣ ترند امروز (TMDB):</b>'];
    for (const m of r.results.slice(0, 8)) lines.push(`• ${escapeHtml(m.title || '')}${m.year ? ` (${m.year})` : ''}${m.rating != null ? ` — ★ ${m.rating}` : ''}`);
    lines.push(`\nمنبع: TMDB — ${live.tehranNow()}`);
    await sendHtml(chatId, { text: lines.join('\n') });
    return;
  }
  // v6.1: a follow-up refining the previous search ("فیلم ایرانیه"،
  // "مال سال ۱۳۵۶"، "اون") refines the STORED results — never a fresh
  // search for the literal words.
  if (await applyMovieRefinement(chatId, userId, q)) return;
  const r = await knowledge.tmdbSearchMovie(q);
  if (!r.ok || !r.results || !r.results.length) {
    await sendHtml(chatId, { text: `چیزی پیدا نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  lastMovieSearch.set(movieContextKey(chatId, userId), { query: q, results: r.results, at: Date.now() });
  await sendMovieResults(chatId, q, r.results, '');
}

// v6.1: header from the result kind (scores worker): live ->
// نتیجه‌ی زنده, next -> بازی بعدی, last -> آخرین بازی; mixed -> one
// section per team, each with its own kind header. League boards
// (no kind) keep the old 'نتیجه‌ی زنده' header.
const SCORE_KIND_HEADER = { live: 'نتیجه‌ی زنده', next: 'بازی بعدی', last: 'آخرین بازی' };
function scoreKindHeader(kind, note) {
  if (kind && SCORE_KIND_HEADER[kind]) return SCORE_KIND_HEADER[kind];
  if (note) return note;
  return 'نتیجه‌ی زنده';
}
function scoreMatchLine(m) {
  return `• ${escapeHtml(m.home || '')} ${m.homeScore != null ? m.homeScore : '-'} : ${m.awayScore != null ? m.awayScore : '-'} ${escapeHtml(m.away || '')}${m.status ? ` (${escapeHtml(m.status)})` : ''}`;
}

// v6.1 gate item 10(b) — live status for /scores: ESPN takes ~10-15 s
// per request from the VM, so the user stared at silence. Same reusable
// live-status pattern as /download and /image (live-status.js): one
// status message, edited in place with elapsed seconds + a real Stop
// button; the result (or the honest failure) edits THAT message, never
// a second permanent message. The edit transport is editHtml (not
// editTaskMessage) so the final scores keep their HTML formatting. A
// stopped fetch delivers nothing. If the status message itself could
// not be sent, fall back to the old plain sendHtml reply.
async function handleScores(chatId, userId, league) {
  if (runningTasks.has(userId)) {
    await sendHtml(chatId, { text: 'یک کار در حال اجراست؛ اول آن را با /cancel لغو کن.' });
    return;
  }
  // NOTE: the handle is named statusTask, not `live` — server.js has a
  // module-level `live` (require('./live')) and handleScores still needs
  // live.tehranNow() for the source line below.
  const statusTask = liveStatus.startLiveTask({
    send: async (text, replyMarkup) => tg('sendMessage', { chat_id: chatId, text, reply_markup: replyMarkup }),
    edit: async (messageId, text, replyMarkup) => { await editHtml(chatId, messageId, text, replyMarkup); },
  }, { id: `t${Date.now()}-${++taskCounter}`, chatId, userId, label: '⚽ نتایج زنده', phase: 'searching', detail: String(league || '').trim().slice(0, 60) });
  runningTasks.set(userId, statusTask.task);
  await statusTask.ready;
  const r = await knowledge.liveScores(scoresFetchImpl(), { league: league || 'eng.1' });
  runningTasks.delete(userId);
  if (statusTask.cancelled) return; // stopped: status already edited to the stopped line; deliver nothing
  const failedNote = (r.failed && r.failed.length) ? `\nمنبع‌های ناموفق: ${escapeHtml(r.failed.join('؛ '))}` : '';
  let text;
  if (!r.ok || !r.matches || !r.matches.length) {
    text = `نتیجه‌ی زنده‌ای نیست: ${escapeHtml(r.error || '')}${failedNote}`;
  } else {
    const lines = [];
    const teamOf = (m, t) => String(m.homeId || '') === String(t.id) || String(m.awayId || '') === String(t.id)
      || (t.name && (m.home === t.name || m.away === t.name));
    if (r.kind === 'mixed' && Array.isArray(r.teams) && r.teams.length > 1) {
      for (const t of r.teams) {
        const tm = r.matches.filter((m) => teamOf(m, t));
        if (!tm.length) continue;
        lines.push(`<b>⚽ ${escapeHtml(t.name || '')} — ${scoreKindHeader(t.kind)}:</b>`);
        for (const m of tm.slice(0, 5)) lines.push(scoreMatchLine(m));
      }
      if (!lines.length) {
        lines.push(`<b>⚽ ${scoreKindHeader(r.kind, r.note)}:</b>`);
        for (const m of r.matches.slice(0, 10)) lines.push(scoreMatchLine(m));
      }
    } else {
      const teamName = Array.isArray(r.teams) && r.teams.length === 1 && r.teams[0].name
        ? `${escapeHtml(r.teams[0].name)} — ` : '';
      lines.push(`<b>⚽ ${teamName}${scoreKindHeader(r.kind, r.note)}:</b>`);
      for (const m of r.matches.slice(0, 10)) lines.push(scoreMatchLine(m));
    }
    lines.push(`\nمنبع: ${escapeHtml(r.source)} — ${live.tehranNow()}${failedNote}`);
    text = lines.join('\n');
  }
  if (statusTask.messageId) await statusTask.finish(text);
  else await sendHtml(chatId, { text });
}

// Test-only scores fetch (gated by mocks.js: SCORES_MOCK=slow|fail +
// MINI_HERMES_TEST_MOCKS=1, like every other test mock): replays the
// real chain — FotMob 404, SofaScore 403 — then a canned ESPN board
// ('slow': a live Coventry 0-0 Ipswich, same shape as the stub
// fixtures in test/v6.1-scores.js; 'fail': ESPN 500) after
// SCORES_MOCK_DELAY_MS (default 3000), so the harness test can prove
// the status message appears BEFORE the slow ESPN call returns. Never
// active in production: mockOn() is false without the flag.
function scoresFetchImpl() {
  if (!mocks.mockOn('SCORES_MOCK', 'slow') && !mocks.mockOn('SCORES_MOCK', 'fail')) return undefined;
  const mode = process.env.SCORES_MOCK;
  const delayMs = Number(process.env.SCORES_MOCK_DELAY_MS || 3000);
  const json200 = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
  const httpFail = (status) => ({ ok: false, status, text: async () => '' });
  return async (url) => {
    const u = String(url);
    if (u.includes('fotmob')) return httpFail(404);
    if (u.includes('sofascore')) return httpFail(403);
    if (u.includes('scoreboard')) {
      await new Promise((res) => setTimeout(res, delayMs));
      if (mode === 'fail') return httpFail(500);
      return json200({ leagues: [{ name: 'English Premier League' }], events: [{
        date: '2026-12-01T20:00Z', name: 'Coventry City vs Ipswich Town',
        status: { type: { state: 'in', detail: "4'", shortDetail: "4'" } },
        competitions: [{ competitors: [
          { homeAway: 'home', team: { id: '388', displayName: 'Coventry City' }, score: '0' },
          { homeAway: 'away', team: { id: '373', displayName: 'Ipswich Town' }, score: '0' },
        ] }],
      }] });
    }
    return httpFail(404);
  };
}

async function handleRadio(chatId, userId, query) {
  const q = (query || '').trim();
  if (!q) { await sendHtml(chatId, { text: 'نام ایستگاه یا کشور را بنویس؛ مثلاً «/radio BBC» یا «/radio ایران».' }); return; }
  const r = await knowledge.searchStations(q);
  if (!r.ok || !r.stations || !r.stations.length) {
    await sendHtml(chatId, { text: `ایستگاهی پیدا نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  const lines = [`<b>♪ رادیو — ${escapeHtml(q)}:</b>`];
  for (const s of r.stations.slice(0, 5)) {
    lines.push(`• <b>${escapeHtml(s.name || '')}</b>${s.country ? ` — ${escapeHtml(s.country)}` : ''}${s.bitrate ? ` — ${s.bitrate} kbps ${escapeHtml(s.codec || '')}` : ''}\n  ${escapeHtml(s.url || '')}`);
  }
  lines.push(`\nمنبع: radio-browser — ${live.tehranNow()}`);
  lines.push('پخش زنده فقط از لینک رسمی ایستگاه است؛ اگر لینک پخش عمومی ندارد، برنامه‌اش را می‌گویم.');
  await sendHtml(chatId, { text: lines.join('\n') });
}

async function handleMusic(chatId, userId, query) {
  const q = (query || '').trim();
  if (!q) { await sendHtml(chatId, { text: 'نام آهنگ، خواننده یا آلبوم را بنویس؛ مثلاً «/music Yellow Coldplay».' }); return; }
  if (/فایل کامل|دانلود.*آهنگ|آهنگ.*کامل/i.test(q)) {
    await sendHtml(chatId, { text: knowledge.FULL_FILE_REFUSAL });
    return;
  }
  const r = await knowledge.itunesSearch(q, 'song');
  if (!r.ok || !r.items || !r.items.length) {
    await sendHtml(chatId, { text: `چیزی پیدا نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  const lines = [`<b>♫ موسیقی — ${escapeHtml(q)}:</b>`];
  for (const it of r.items.slice(0, 5)) {
    lines.push(`• <b>${escapeHtml(it.track || '')}</b> — ${escapeHtml(it.artist || '')}${it.album ? ` (${escapeHtml(it.album)})` : ''}${it.release ? ` — ${it.release}` : ''}${it.preview_url ? `\n  پیش‌نمایش ۳۰ ثانیه‌ای: ${escapeHtml(it.preview_url)}` : ''}${it.track_url ? `\n  لینک رسمی: ${escapeHtml(it.track_url)}` : ''}`);
  }
  lines.push(`\nمنبع: iTunes — ${live.tehranNow()}`);
  await sendHtml(chatId, { text: lines.join('\n') });
}

// --- Reminders / notes / watchers (schedule.js) --------------------------
// In-process only: the codespace has no cron and it SLEEPS, so a reminder
// or watcher alert fires ONLY while the bot is awake. Every reply that
// creates one says so plainly.
const scheduler = new schedule.Scheduler(async (ev) => {
  try {
    if (ev.type === 'report') {
      // v6: scheduled reports + sports alerts. Reports are rebuilt LIVE
      // at fire time (never stale content); alerts fire only on a real
      // change in the live feed — a no-change check stays silent.
      if (ev.kind === 'sports-alerts') {
        const res = await alerts.checkAlerts(ev.userId);
        if (!res.ok) {
          await sendHtml(ev.chatId, { text: `⚽ هشدار مسابقه خوانده نشد: ${escapeHtml(res.error || '')}` });
        } else if ((res.alerts || []).length) {
          await sendHtml(ev.chatId, { text: `⚽ هشدار مسابقه:\n${escapeHtml(res.alerts.map((a) => a.text).join('\n'))}` });
        }
      } else {
        const rep = await reports.buildReport(ev.kind, { userId: ev.userId });
        if (rep.ok) await sendHtml(ev.chatId, { text: `✦ گزارش «${escapeHtml(ev.kind)}»:\n${escapeHtml(rep.text)}` });
        else await sendHtml(ev.chatId, { text: `✦ گزارش ساخته نشد: ${escapeHtml(rep.error || '')}` });
      }
      return;
    }
    await sendHtml(ev.chatId, { text: `⏰ یادآوری: ${escapeHtml(ev.text)}\n(ربات فقط وقتی بیدار است یادآوری می‌فرستد.)` });
  } catch { /* chat gone — drop it */ }
});

// --- Browser sessions (in-chat visible browser) ----------------------------
// Telegram cannot embed a truly interactive live browser — the
// screenshot + step-control loop is the real in-chat equivalent.

const browserSessions = new Map(); // userId -> { session, chatId, photoMessageId, url }
const awaitingBrowserUrl = new Set(); // userIds waiting to send a URL
const awaitingWeatherCity = new Set(); // v4: weather button asked for a city
const awaitingCurrency = new Set(); // v4: currency button asked for a currency
// Batch K port: a tapped skill waits for the user's next message —
// that message IS the skill's input (Vega mode activation). A slash
// command cancels it, like every other pending prompt.
const pendingSkill = new Map(); // userId -> { name, category, chatId }

function browserStatusCaption(s) {
  return `▣ مرورگر — ${s.url || ''}\n${s.lastAction || ''}\n«ادامه بده» را بزن یا دستور بده (مثلاً «کلیک کن»، «پر کن»، «برو به ...»).`;
}

async function sendBrowserShot(chatId, userId, snap) {
  const st = browserSessions.get(userId);
  if (!st) return;
  const caption = browserStatusCaption({ url: snap.url, lastAction: snap.action || '' });
  const keyboard = { inline_keyboard: [[btn(UI_TEXT.buttons.continueBtn, 'browser:continue'), btn(UI_TEXT.buttons.stop, 'browser:stop')]] };
  if (!snap.screenshot) {
    await sendHtml(chatId, { text: escapeHtml(caption), reply_markup: keyboard });
    return;
  }
  const tmp = path.join(os.tmpdir(), `mini-hermes-browser-${userId}-${Date.now()}.png`);
  fs.writeFileSync(tmp, snap.screenshot);
  try {
    const sent = await sendTelegramFile('sendPhoto', chatId, tmp, 'browser.png', caption);
    // sendTelegramFile does not take reply_markup; attach controls by
    // editing the caption with the keyboard (caption edit keeps photo).
    if (sent && sent.message_id) {
      st.photoMessageId = sent.message_id;
      try {
        await tg('editMessageCaption', { chat_id: chatId, message_id: sent.message_id, caption, reply_markup: keyboard });
      } catch { /* caption edit failed — photo still shows the status */ }
    }
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

async function startBrowserSession(chatId, userId, argText) {
  const url = (argText || '').trim().match(/https?:\/\/\S+/)?.[0]
    || ((argText || '').trim() ? `https://${(argText || '').trim().split(/\s+/)[0]}` : '');
  if (!url) {
    awaitingBrowserUrl.add(userId);
    await sendHtml(chatId, { text: UI_TEXT.browserAskUrl });
    return;
  }
  const avail = browse.isBrowserAvailable();
  if (!avail.available) {
    await sendHtml(chatId, { text: UI_TEXT.browserNotInstalled });
    return;
  }
  const old = browserSessions.get(userId);
  if (old) { try { await old.session.close(); } catch { /* ignore */ } }
  const session = browse.createBrowserSession(userId, chatId);
  browserSessions.set(userId, { session, chatId, photoMessageId: null, url });
  const opened = await session.open(url);
  if (!opened.ok && opened.blocked) {
    await sendBrowserShot(chatId, userId, { url: opened.url, action: 'چالش امنیتی', screenshot: opened.screenshot });
    await sendHtml(chatId, { text: UI_TEXT.challengeHandoff });
    return;
  }
  if (!opened.ok) {
    browserSessions.delete(userId);
    await sendHtml(chatId, { text: `صفحه باز نشد: ${escapeHtml(opened.error || '')}` });
    return;
  }
  await sendBrowserShot(chatId, userId, opened);
}

async function browserStep(chatId, userId, instruction) {
  const st = browserSessions.get(userId);
  if (!st) return false;
  const prevUrl = st.session.url;
  const res = await st.session.act(instruction);
  if (!res.ok && res.blocked) {
    await sendBrowserShot(chatId, userId, { url: res.url, action: 'چالش امنیتی', screenshot: res.screenshot });
    await sendHtml(chatId, { text: UI_TEXT.challengeHandoff });
    return true;
  }
  if (!res.ok) {
    await sendHtml(chatId, { text: `مرورگر: ${escapeHtml(res.error || '')}` });
    return true;
  }
  // Page genuinely changed -> fresh photo (delete the old one first);
  // same page -> edit the caption only.
  if (res.url && res.url !== prevUrl && st.photoMessageId) {
    try { await tg('deleteMessage', { chat_id: chatId, message_id: st.photoMessageId }); } catch { /* ignore */ }
    st.photoMessageId = null;
  }
  await sendBrowserShot(chatId, userId, res);
  return true;
}

async function stopBrowserSession(chatId, userId) {
  const st = browserSessions.get(userId);
  if (!st) return false;
  try { await st.session.close(); } catch { /* ignore */ }
  browserSessions.delete(userId);
  if (st.photoMessageId) {
    try {
      await tg('editMessageCaption', { chat_id: chatId, message_id: st.photoMessageId, caption: '▣ مرورگر — متوقف شد.' });
    } catch { /* ignore */ }
  } else {
    await sendHtml(chatId, { text: 'مرورگر متوقف شد.' });
  }
  return true;
}

// --- Login flows -----------------------------------------------------------
// Credentials are used AT THE TIME and never stored: never in the
// session file, never in the memory file, never echoed in chat, never
// logged. The credential messages are deleted from the chat (best
// effort) right after use. The login-step check in handleTrigger runs
// BEFORE any history/memory write, so credentials never enter context.

const awaitingLogin = new Map(); // userId -> { step, url, username, session, chatId }
const awaitingUserbotLogin = new Map(); // v4: userId -> { step, phone, hash, code } — RAM ONLY, never persisted, never logged

async function startLoginFlow(chatId, userId, argText) {
  if (browse.isAbuseRequest(argText || '')) {
    await sendHtml(chatId, { text: UI_TEXT.abuseRefusal });
    return;
  }
  const url = (argText || '').trim().match(/https?:\/\/\S+/)?.[0] || '';
  if (!url) {
    awaitingLogin.set(userId, { step: 'url', url: '', username: '', session: null, chatId });
    await sendHtml(chatId, { text: UI_TEXT.loginAskUrl });
    return;
  }
  await beginLogin(chatId, userId, url);
}

async function beginLogin(chatId, userId, url) {
  const avail = browse.isBrowserAvailable();
  if (!avail.available) {
    await sendHtml(chatId, { text: UI_TEXT.browserNotInstalled });
    return;
  }
  const session = browse.createBrowserSession(userId, chatId);
  const restored = await session.restoreSession(url);
  if (restored) {
    const opened = await session.open(url);
    if (opened.ok) {
      await sendHtml(chatId, { text: `نشست ذخیره‌شده برای ${escapeHtml(browse.siteKey(url))} بازیابی شد؛ وارد هستی.` });
      try { await session.close(); } catch { /* ignore */ }
      return;
    }
  }
  awaitingLogin.set(userId, { step: 'user', url, username: '', session, chatId });
  await sendHtml(chatId, { text: UI_TEXT.loginAskUser });
}

async function handleLoginStep(msg, cleanText) {
  const userId = msg.from?.id || 0;
  const chatId = msg.chat.id;
  const st = awaitingLogin.get(userId);
  if (!st) return false;
  // Delete the credential message from the chat (best effort) so the
  // password/username does not stay in history. Never log the value.
  const msgId = msg.message_id;
  if (st.step === 'url') {
    const url = cleanText.match(/https?:\/\/\S+/)?.[0] || '';
    if (!url) {
      await sendHtml(chatId, { text: 'آدرس درست نیست؛ آدرس کامل را بفرست (با https://).' });
      return true;
    }
    awaitingLogin.delete(userId);
    await beginLogin(chatId, userId, url);
    return true;
  }
  if (st.step === 'user') {
    st.username = cleanText.slice(0, 200);
    st.step = 'pass';
    try { await tg('deleteMessage', { chat_id: chatId, message_id: msgId }); } catch { /* ignore */ }
    await sendHtml(chatId, { text: UI_TEXT.loginAskPass });
    return true;
  }
  if (st.step === 'pass') {
    const password = cleanText;
    const username = st.username;
    const url = st.url;
    const session = st.session;
    awaitingLogin.delete(userId);
    try { await tg('deleteMessage', { chat_id: chatId, message_id: msgId }); } catch { /* ignore */ }
    const res = await browse.loginWith(session, url, username, password);
    if (res.ok) {
      await sendHtml(chatId, { text: `ورود انجام شد؛ نشست ${escapeHtml(browse.siteKey(url))} ذخیره شد.` });
      if (res.screenshot) {
        const tmp = path.join(os.tmpdir(), `mini-hermes-login-${userId}-${Date.now()}.png`);
        fs.writeFileSync(tmp, res.screenshot);
        try { await sendTelegramFile('sendPhoto', chatId, tmp, 'login.png', 'صفحه بعد از ورود'); } catch { /* ignore */ }
        finally { try { fs.unlinkSync(tmp); } catch { /* ignore */ } }
      }
      try { await session.close(); } catch { /* ignore */ }
      return true;
    }
    if (res.need === 'code') {
      st.step = 'code';
      st.session = session;
      awaitingLogin.set(userId, st);
      if (res.screenshot) {
        const tmp = path.join(os.tmpdir(), `mini-hermes-login-${userId}-${Date.now()}.png`);
        fs.writeFileSync(tmp, res.screenshot);
        try { await sendTelegramFile('sendPhoto', chatId, tmp, 'challenge.png', 'چالش ورود'); } catch { /* ignore */ }
        finally { try { fs.unlinkSync(tmp); } catch { /* ignore */ } }
      }
      await sendHtml(chatId, { text: `${escapeHtml(res.error || '')}\n${UI_TEXT.loginAskCode}` });
      return true;
    }
    if (res.need === 'captcha' || res.need === 'challenge') {
      if (res.screenshot) {
        const tmp = path.join(os.tmpdir(), `mini-hermes-login-${userId}-${Date.now()}.png`);
        fs.writeFileSync(tmp, res.screenshot);
        try { await sendTelegramFile('sendPhoto', chatId, tmp, 'challenge.png', 'چالش امنیتی'); } catch { /* ignore */ }
        finally { try { fs.unlinkSync(tmp); } catch { /* ignore */ } }
      }
      await sendHtml(chatId, { text: UI_TEXT.challengeHandoff });
      try { await session.close(); } catch { /* ignore */ }
      return true;
    }
    await sendHtml(chatId, { text: `ورود نشد: ${escapeHtml(res.error || '')}` });
    try { await session.close(); } catch { /* ignore */ }
    return true;
  }
  if (st.step === 'code') {
    const code = cleanText.trim();
    const session = st.session;
    awaitingLogin.delete(userId);
    try { await tg('deleteMessage', { chat_id: chatId, message_id: msgId }); } catch { /* ignore */ }
    const res = await session.act(`پر کن کد ${code}`);
    if (res.ok) {
      await session.persistSession();
      await sendHtml(chatId, { text: 'کد قبول شد؛ ورود انجام شد و نشست ذخیره شد.' });
    } else {
      await sendHtml(chatId, { text: `کد قبول نشد: ${escapeHtml(res.error || '')}` });
    }
    try { await session.close(); } catch { /* ignore */ }
    return true;
  }
  return false;
}

// --- Group streaming -------------------------------------------------------

const streamControllers = new Map(); // chatId -> StreamController
let streamDaemon = null; // v5: supervised `stream.py --serve` child (or null)
let streamDaemonStatus = 'بررسی نشده'; // v5: plain reason when the daemon never started

function userbotLoggedIn() {
  // v4: login.py writes userbot/<phone-digits>.session — ANY session
  // file in userbot/ counts as logged in (one account at a time).
  try {
    if (process.env.USERBOT_SESSION) return true;
    const dir = path.join(__dirname, 'userbot');
    return fs.readdirSync(dir).some((f) => f.endsWith('.session'));
  } catch { return false; }
}

function streamControllerFor(chatId) {
  if (!streamControllers.has(chatId)) {
    streamControllers.set(chatId, new streamMod.StreamController({
      loggedIn: mocks.mockOn('STREAM_MOCK') ? true : userbotLoggedIn(),
      videoCapable: process.env.STREAM_VIDEO_CAPABLE === '1',
    }));
  }
  // v6: refresh auth on every access — a controller created before
  // /userbot login kept stale loggedIn=false forever and refused
  // every group stream even after a successful login.
  const c = streamControllers.get(chatId);
  c.refreshAuth(mocks.mockOn('STREAM_MOCK') ? true : userbotLoggedIn(), process.env.STREAM_VIDEO_CAPABLE === '1');
  return c;
}

// v6: the live RTMP push (if any) for a chat, as an honest status line.
// rtmpStatus() is the registry truth (state + real bytes pushed); the
// chat-local rtmpPushes entry alone has no state.
function rtmpPanelLine(chatId) {
  const push = rtmpPushes.get(chatId);
  if (!push) return streamMod.rtmpStatusLine(null, TOOLS.ffmpeg);
  const st = streamMod.rtmpStatus(push.id);
  if (!st.ok) return streamMod.rtmpStatusLine(null, TOOLS.ffmpeg);
  return streamMod.rtmpStatusLine({ state: st.state, startedAt: st.startedAt, error: st.error }, TOOLS.ffmpeg);
}

function streamStatusText(ctrl, chatId) {
  const s = ctrl.state;
  const cur = ctrl.current;
  const liveRtmp = chatId !== undefined && rtmpPushes.has(chatId);
  const lines = [`<b>► پخش گروهی:</b> ${s === 'playing' ? 'در حال پخش' : s === 'paused' ? 'متوقف موقت' : liveRtmp ? 'پخش زنده‌ی RTMP فعال است' : 'فعال نیست'}`];
  if (cur) lines.push(`فایل: <code>${escapeHtml(cur.title || cur.file)}</code>`);
  if (ctrl.queue.length) lines.push(`صف: ${ctrl.queue.length} مورد`);
  // v6.1 RTMP fix: the "یوزربات وارد نشده" line belongs to the
  // voice-chat path ONLY. When an RTMP push is live the panel must
  // never blame the userbot — RTMP needs no login at all.
  if (!ctrl.loggedIn && !liveRtmp) lines.push(UI_TEXT.userbotNotLoggedIn);
  if (chatId !== undefined) lines.push(rtmpPanelLine(chatId));
  return lines.join('\n');
}

async function handleStreamCommand(chatId, userId, args, msg) {
  // v4.1: /stream with a media link + rtmps key works in DM and in the
  // group via RTMP ingest — no login needed, no group-only refusal.
  const scanned = scanStreamUrls(args || '');
  if (scanned.rtmpUrl && scanned.mediaUrl) {
    await startRtmpFlow(chatId, scanned.mediaUrl, scanned.rtmpUrl);
    return;
  }
  if (scanned.rtmpUrl && !scanned.mediaUrl) {
    // v6: the file link may have arrived in an earlier message — the
    // pair combines across messages (30 min), it is not lost.
    const pair = streamMod.rememberStreamPart(pendingStreamParts, chatId, { rtmpUrl: scanned.rtmpUrl });
    if (pair) {
      await startRtmpFlow(chatId, pair.mediaUrl, pair.rtmpUrl);
      return;
    }
    await sendHtml(chatId, { text: 'کلید پخش زنده (rtmps) را فرستادی، ولی لینک فایل را نفرستادی — بدون فایل چیزی برای پخش نیست. لینک مستقیم فایل (mkv/mp4/webm) را هم بفرست تا همان را زنده پخش کنم.' });
    return;
  }
  const isGroup = msg.chat.type === 'group' || msg.chat.type === 'supergroup';
  if (!isGroup) {
    await sendHtml(chatId, { text: 'پخش گروهی فقط در گروه معنا دارد؛ در گروه بنویس /stream.' });
    return;
  }
  const ctrl = streamControllerFor(chatId);
  const file = lastFile.get(userId);
  const target = (args || '').trim() || (file ? file.path : '');
  if (!target) {
    await sendHtml(chatId, { text: UI_TEXT.streamAskFile });
    return;
  }
  const r = await ctrl.start(chatId, target, file ? file.name : undefined);
  if (!r.ok) {
    if (r.fallback === 'file' && file) {
      await sendHtml(chatId, { text: UI_TEXT.streamFallbackFile });
      await sendTelegramFile(file.kind === 'video' ? 'sendVideo' : file.kind === 'audio' ? 'sendAudio' : 'sendDocument', chatId, file.path, file.name);
      return;
    }
    await sendHtml(chatId, { text: `پخش نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  await sendHtml(chatId, { text: streamStatusText(ctrl, chatId), reply_markup: streamKeyboard() });
}

// --- Documents / games / dev ------------------------------------------------

async function handleDocCommand(chatId, userId, args) {
  const parts = (args || '').trim().split(/\s+/).filter(Boolean);
  const kind = (parts[0] || '').toLowerCase();
  if (!['docx', 'xlsx', 'pptx', 'pdf'].includes(kind)) {
    await sendHtml(chatId, { text: 'قالب را بگو: docx ، xlsx ، pptx یا pdf — مثلاً «/doc docx گزارش».' });
    return { ok: false, error: 'قالب سند مشخص نشد.' };
  }
  const title = parts.slice(1).join(' ') || 'سند';
  const r = await runDocBuild({ kind: 'doc-build', userId, chatId, messageId: 0, prompt: `${kind} ${title}`, genre: null, title });
  if (!r.ok) {
    await sendHtml(chatId, { text: `سند ساخته نشد: ${escapeHtml(r.error || '')}` });
  }
  return r;
}

async function handleGameCommand(chatId, userId, args) {
  const raw = ((args || '').trim().split(/\s+/)[0] || 'runner').toLowerCase();
  const genre = games.normalizeGenre ? games.normalizeGenre(raw) : raw;
  const title = genre === 'backgammon' ? 'تخته‌نرد' : `بازی ${genre}`;
  const r = await buildAndSendGame(chatId, userId, { genre, title, prompt: args });
  if (!r.ok) {
    await sendHtml(chatId, { text: `بازی ساخته شد ولی تایید نشد: ${escapeHtml(r.error || '')}` });
  }
  return r;
}

async function handleSiteCommand(chatId, userId, args) {
  // Multi-file site: «/site چندفایلی <نام>» — index.html + style.css +
  // app.js as real files, each verified on disk, app.js syntax-checked.
  if (/چندفایلی|چند فایل|multi/i.test(args || '')) {
    const title = (args || '').trim().replace(/چندفایلی|چند فایل|multi/gi, '').trim() || 'سایت من';
    const dir = path.join(os.tmpdir(), `mini-hermes-site-${Date.now()}`);
    const r = dev.buildMultiFileSite(title, dir);
    const missing = r.files.filter((f) => !fs.existsSync(path.join(dir, f)));
    if (missing.length) {
      await sendHtml(chatId, { text: `سایت چندفایلی ساخته نشد؛ این فایل‌ها نیست: ${escapeHtml(missing.join('، '))}` });
      return;
    }
    const jsCheck = await new Promise((resolve) => {
      execFile('node', ['--check', path.join(dir, 'app.js')], { timeout: 15000 }, (err) => resolve(!err));
    });
    if (!jsCheck) {
      await sendHtml(chatId, { text: 'سایت چندفایلی ساخته شد ولی app.js خطای سینتکس دارد.' });
      return;
    }
    for (const f of r.files) {
      const v = await work.verifyFile(path.join(dir, f));
      await sendTelegramFile('sendDocument', chatId, path.join(dir, f), f,
        f === r.files[r.files.length - 1]
          ? `سایت چندفایلی ساخته شد و تایید شد: ${r.files.join('، ')} — app.js سینتکس درست دارد. دیپلوی فقط با تایید صریح تو.`
          : `${f} — ${v.bytes} بایت، ${v.lines} خط.`);
    }
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    return;
  }
  const kind = ((args || '').trim().split(/\s+/)[0] || 'landing').toLowerCase();
  const title = (args || '').trim().split(/\s+/).slice(1).join(' ') || 'سایت من';
  const r = await runSiteBuild({ kind: 'site-build', userId, chatId, messageId: 0, prompt: `سایت بساز ${kind} ${title}`, genre: null, title });
  if (!r.ok) {
    await sendHtml(chatId, { text: `سایت ساخته شد ولی تایید نشد: ${escapeHtml(r.error || '')}` });
  }
  return r;
}

async function handleBotCommand(chatId, userId, args) {
  const name = ((args || '').trim().split(/\s+/)[0] || 'my-bot').toLowerCase();
  const outPath = path.join(os.tmpdir(), `mini-hermes-bot-${Date.now()}.js`);
  fs.writeFileSync(outPath, dev.buildBotScaffold(name), 'utf8');
  const v = await dev.verifyBotScaffold(outPath);
  if (!v.ok) {
    await sendHtml(chatId, { text: `بات ساخته شد ولی تایید نشد: ${escapeHtml(v.error || '')}` });
    return;
  }
  await sendTelegramFile('sendDocument', chatId, outPath, `${name}.js`,
    `بات تلگرام ساخته شد و تایید شد: سینتکس درست، حلقه‌ی پولینگ و دستور /start و دکمه‌ها سر جاشان است. راه‌اندازی: ۱) در @BotFather با /newbot بات بساز و توکن بگیر ۲) TELEGRAM_BOT_TOKEN=توکن ۳) node ${name}.js`);
  try { fs.unlinkSync(outPath); } catch { /* ignore */ }
}

// v4 — shared userbot environment check (stream.py --check).
async function userbotEnv() {
  try {
    const out = await new Promise((resolve) => {
      execFile('python3', [path.join(__dirname, 'userbot', 'stream.py'), '--check'], { timeout: 30000 }, (err, stdout) => resolve(err ? '' : stdout));
    });
    return out ? JSON.parse(out).env : null;
  } catch { return null; }
}

// v5: start the userbot stream daemon at boot, supervised. Only when
// Telethon is installed AND a userbot session exists — otherwise log
// plainly why group-call streaming is unavailable. Never auto-login,
// never create a session. Skipped in test mode (mock flag set).
async function startStreamDaemonIfReady() {
  if (mocks.testMocksEnabled()) {
    streamDaemonStatus = 'خاموش (حالت تست)';
    console.log('[mini-hermes] stream daemon skipped: test mocks enabled');
    return;
  }
  const env = await userbotEnv();
  const pre = streamMod.streamDaemonPreconditions({
    telethon: !!(env && env.telethon),
    loggedIn: userbotLoggedIn(),
    sidecarExists: fs.existsSync(path.join(__dirname, 'userbot', 'stream.py')),
  });
  if (!pre.ok) {
    streamDaemonStatus = `غیرفعال — ${pre.reason}`;
    console.log(`[mini-hermes] group-call streaming unavailable: ${pre.reason}`);
    return;
  }
  streamDaemon = streamMod.startStreamDaemon({
    onLog: (line) => console.log(`[mini-hermes] stream-daemon: ${line}`),
  });
  streamDaemonStatus = 'در حال اجرا';
  console.log('[mini-hermes] stream daemon starting (userbot/stream.py --serve)');
}

// v5: one-line stream-daemon state for /status (live handle state when
// the daemon was started, otherwise the plain start-time reason).
function streamDaemonLine() {
  if (streamDaemon) {
    const st = streamDaemon.state;
    if (st === 'running') return 'پخش گروهی (daemon): در حال اجرا';
    if (st === 'failed') return 'پخش گروهی (daemon): از کار افتاد (تا راه‌اندازی دوبارهٔ ربات)';
    return `پخش گروهی (daemon): ${st}`;
  }
  return `پخش گروهی (daemon): ${streamDaemonStatus}`;
}

// v5: one-line summary of the last recorded AI diagnosis for /status.
function healDiagnosisLine() {
  const d = heal.lastDiagnosis();
  if (!d) return 'آخرین عیب‌یابی: هنوز عیب‌یابی‌ای ثبت نشده.';
  const mins = Math.max(0, Math.floor((Date.now() - d.at) / 60000));
  const when = mins === 0 ? 'همین حالا' : `${mins} دقیقه پیش`;
  return `آخرین عیب‌یابی: ${escapeHtml(d.summary)} (${when})`;
}

// Userbot status + onboarding. v4: login happens IN CHAT (phone ->
// SMS code -> 2FA password) via userbot-login.js; the phone/code/
// password pass through RAM only and are never stored or logged.
async function handleUserbotCommand(chatId, userId, args) {
  const loggedIn = userbotLoggedIn();
  const env = await userbotEnv();
  const lines = ['<b>⚿ یوزربات:</b>'];
  lines.push(loggedIn ? 'وضعیت: وارد شده (فایل نشست هست).' : 'وضعیت: وارد نشده — پخش گروهی ممکن نیست.');
  if (env) {
    lines.push(`Telethon: ${env.telethon ? 'نصب است' : 'نصب نیست'} — py-tgcalls: ${env.pytgcalls ? 'نصب است' : 'نصب نیست'} — ffmpeg: ${env.ffmpeg ? 'هست' : 'نیست'}`);
  } else {
    lines.push('بررسی محیط انجام نشد (stream.py جواب نداد).');
  }
  if (!loggedIn) {
    lines.push('برای ورود، دکمه‌ی «ورود از داخل چت» را بزن و شماره موبایل را بفرست؛ بعد کد پیامکی و اگر لازم شد رمز دومرحله‌ای.');
    await sendHtml(chatId, {
      text: lines.join('\n'),
      reply_markup: nav.ensureBack({ inline_keyboard: [[btn(UI_TEXT.buttons.userbotLogin, 'userbot:login'), btn(UI_TEXT.buttons.installTools, 'userbot:install')]] }),
    });
    return;
  }
  // v6.3 — telegram-mcp sidecar: read-only entries from the /userbot
  // panel, only when logged in. The sidecar itself stays localhost-only.
  lines.push('سایدکار تلگرام (MCP): با /mcp کار می‌کند — گفت‌وگوها، تاریخچه، اطلاعات چت، پیام و دکمه.');
  await sendHtml(chatId, {
    text: lines.join('\n'),
    reply_markup: nav.ensureBack({ inline_keyboard: [[btn('▣ وضعیت سایدکار', 'mcp:status'), btn('▣ گفت‌وگوها', 'mcp:dialogs')]] }),
  });
}

// v6.3 — /mcp command: act as the logged-in user account through the
// telegram-mcp sidecar (userbot/mcp.py on 127.0.0.1:8765). Subcommands:
//   /mcp | /mcp status        sidecar up? + tool list
//   /mcp dialogs              list dialogs + folders
//   /mcp history <chat> [n]   recent messages of a chat
//   /mcp info <chat>          channel/group/user info
//   /mcp send <chat> <text>   send a message as the account
//   /mcp click <chat> <msg> <button>  press an inline button (index or text)
// Without a logged-in session every subcommand answers honestly that
// the userbot is not logged in — nothing is ever faked.
async function handleMcpCommand(chatId, userId, args) {
  const parts = (args || '').trim().split(/\s+/).filter(Boolean);
  const sub = (parts[0] || 'status').toLowerCase();
  if (sub === 'status') {
    const st = await mcpBridge.status();
    if (!st.up) {
      await sendHtml(chatId, { text: `سایدکار تلگرام روشن نیست.\n${escapeHtml(st.reason || '')}` });
      return;
    }
    await sendHtml(chatId, { text: `سایدکار تلگرام روشن است (127.0.0.1:8765).\nابزارها: ${escapeHtml((st.tools || []).join(', ') || '—')}\n\n/mcp dialogs — گفت‌وگوها و پوشه‌ها\n/mcp history <چت> [تعداد] — پیام‌های اخیر یک چت\n/mcp info <چت> — اطلاعات کانال/گروه/کاربر\n/mcp send <چت> <متن> — پیام به‌عنوان حساب کاربری\n/mcp click <چت> <شماره پیام> <دکمه> — زدن دکمه‌ی شیشه‌ای` });
    return;
  }
  if (sub === 'dialogs') {
    const r = await mcpBridge.listDialogs(20);
    if (!r.ok) { await sendHtml(chatId, { text: `گفت‌وگوها خوانده نشد: ${escapeHtml(r.error || '')}` }); return; }
    const lines = ['<b>گفت‌وگوها:</b>'];
    for (const d of (r.dialogs || []).slice(0, 20)) {
      lines.push(`• ${escapeHtml(d.name || '')} (${d.id})${d.unread_count ? ` — ${d.unread_count} خوانده‌نشده` : ''}`);
    }
    if ((r.folders || []).length) {
      lines.push('', '<b>پوشه‌ها:</b>');
      for (const f of r.folders) lines.push(`• ${escapeHtml(f.title || '')} — ${f.dialog_count} گفت‌وگو`);
    }
    if (!lines.length) lines.push('گفت‌وگویی نیست.');
    await sendHtml(chatId, { text: lines.join('\n') });
    return;
  }
  if (sub === 'history') {
    const chat = parts[1];
    if (!chat) { await sendHtml(chatId, { text: 'چت را بگو؛ مثلاً «/mcp history @FamilyNight 10».' }); return; }
    const n = Math.max(1, Math.min(Number(parts[2]) || 10, 50));
    const r = await mcpBridge.readHistory(chat, n);
    if (!r.ok) { await sendHtml(chatId, { text: `تاریخچه خوانده نشد: ${escapeHtml(r.error || '')}` }); return; }
    const lines = [`<b>پیام‌های اخیر ${escapeHtml(String(chat))}:</b>`];
    for (const m of (r.messages || [])) {
      lines.push(`• #${m.id}${m.date ? ` — ${escapeHtml(m.date.slice(0, 19).replace('T', ' '))}` : ''}${m.has_buttons ? ' — دکمه دارد' : ''}\n${escapeHtml((m.text || '').slice(0, 300))}`);
    }
    if (!(r.messages || []).length) lines.push('پیامی نیست.');
    await sendHtml(chatId, { text: lines.join('\n') });
    return;
  }
  if (sub === 'info') {
    const chat = parts[1];
    if (!chat) { await sendHtml(chatId, { text: 'چت را بگو؛ مثلاً «/mcp info @FamilyNight».' }); return; }
    const r = await mcpBridge.getChatInfo(chat);
    if (!r.ok) { await sendHtml(chatId, { text: `اطلاعات چت خوانده نشد: ${escapeHtml(r.error || '')}` }); return; }
    const c = r.chat || {};
    await sendHtml(chatId, { text: `<b>${escapeHtml(c.title || '')}</b>\nشناسه: ${c.id}\nنوع: ${escapeHtml(c.type || '')}${c.username ? `\nنام کاربری: @${escapeHtml(c.username)}` : ''}${c.participants_count != null ? `\nاعضا: ${c.participants_count}` : ''}${c.about ? `\n${escapeHtml(c.about)}` : ''}` });
    return;
  }
  if (sub === 'send') {
    const chat = parts[1];
    const text = parts.slice(2).join(' ');
    if (!chat || !text) { await sendHtml(chatId, { text: 'چت و متن را بگو؛ مثلاً «/mcp send @FamilyNight سلام».' }); return; }
    const r = await mcpBridge.sendMessage(chat, text);
    await sendHtml(chatId, { text: r.ok ? `پیام به‌عنوان حساب کاربری فرستاده شد (شماره پیام: ${r.message_id}).` : `پیام فرستاده نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  if (sub === 'click') {
    const chat = parts[1];
    const mid = Number(parts[2]);
    const button = parts[3];
    if (!chat || !mid || button === undefined) { await sendHtml(chatId, { text: 'چت، شماره پیام و دکمه را بگو؛ مثلاً «/mcp click @FamilyNight 123 0» (شماره دکمه) یا «/mcp click @FamilyNight 123 تایید».' }); return; }
    const btnArg = /^\d+$/.test(button) ? Number(button) : parts.slice(3).join(' ');
    const r = await mcpBridge.clickButton(chat, mid, btnArg);
    if (!r.ok) {
      // Proof of what actually exists: list the message's real buttons.
      const avail = Array.isArray(r.available) && r.available.length
        ? `\nدکمه‌های این پیام: ${r.available.map((b) => `«${escapeHtml(String(b))}»`).join('، ')}`
        : '\nاین پیام هیچ دکمه‌ای ندارد.';
      await sendHtml(chatId, { text: `دکمه زده نشد: ${escapeHtml(r.error || '')}${avail}` });
      return;
    }
    // Verified outcome with proof: the button's own text + what the
    // press returned (the bot's answer toast/alert, or the URL).
    const proof = r.proof || {};
    const proofText = proof.kind === 'url' ? `\nباز شد: ${escapeHtml(proof.url || '')}`
      : proof.kind === 'callback' && proof.answer ? `\nجواب بات: ${escapeHtml(proof.answer)}${proof.alert ? ' (هشدار)' : ''}`
      : '';
    await sendHtml(chatId, { text: `دکمه «${escapeHtml(String(r.button_text ?? btnArg))}» روی پیام #${mid} زده شد.${proofText}` });
    return;
  }
  await sendHtml(chatId, { text: 'دستور ناشناخته. /mcp status | dialogs | history | info | send | click' });
}

// v4 — in-chat userbot login: phone -> SMS code -> 2FA password.
// State lives in awaitingUserbotLogin (RAM only). The phone, code and
// password NEVER reach the AI, the history, or the memory file.
async function handleUserbotLoginStep(msg, cleanText) {
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  const st = awaitingUserbotLogin.get(userId);
  if (!st) return;
  if (st.step === 'phone') {
    const phone = cleanText.replace(/[\s-]/g, '');
    if (!/^\+?\d{10,15}$/.test(phone)) {
      await sendHtml(chatId, { text: 'شماره درست نیست؛ با کد کشور بفرست؛ مثلاً +989123456789.' });
      return;
    }
    const r = await userbotLogin.startLogin(phone);
    if (!r.ok) {
      awaitingUserbotLogin.delete(userId);
      await sendHtml(chatId, { text: `ورود نشد: ${escapeHtml(r.error || '')}` });
      return;
    }
    awaitingUserbotLogin.set(userId, { step: 'code', phone, hash: r.hash });
    await sendHtml(chatId, { text: UI_TEXT.userbotAskCode });
    return;
  }
  if (st.step === 'code') {
    const code = cleanText.replace(/\s/g, '');
    if (!/^\d{4,8}$/.test(code)) {
      await sendHtml(chatId, { text: 'کد پیامکی را فقط با عدد بفرست؛ مثلاً 12345.' });
      return;
    }
    const r = await userbotLogin.submitCode(st.phone, st.hash, code);
    if (r.ok) {
      awaitingUserbotLogin.delete(userId);
      await sendHtml(chatId, { text: `${UI_TEXT.userbotLoginDone}\nحساب: ${escapeHtml((r.user && (r.user.username || String(r.user.id))) || '')}` });
      return;
    }
    if (/دومرحله‌ای/.test(r.error || '')) {
      awaitingUserbotLogin.set(userId, { step: 'password', phone: st.phone, hash: st.hash, code });
      await sendHtml(chatId, { text: UI_TEXT.userbotAskPassword });
      return;
    }
    await sendHtml(chatId, { text: `کد قبول نشد: ${escapeHtml(r.error || '')}\nدوباره بفرست یا /cancel بزن.` });
    return;
  }
  if (st.step === 'password') {
    const r = await userbotLogin.submitCode(st.phone, st.hash, st.code, cleanText);
    awaitingUserbotLogin.delete(userId);
    if (!r.ok) {
      await sendHtml(chatId, { text: `ورود نشد: ${escapeHtml(r.error || '')}` });
      return;
    }
    await sendHtml(chatId, { text: `${UI_TEXT.userbotLoginDone}\nحساب: ${escapeHtml((r.user && (r.user.username || String(r.user.id))) || '')}` });
    return;
  }
}

// Read a page's rendered text (one-shot, no session). The /browse
// session shows screenshot + status only; this is the text route.
async function handleReadPageCommand(chatId, userId, args) {
  const url = ((args || '').trim().match(/https?:\/\/\S+/) || [])[0] || '';
  if (!url) {
    await sendHtml(chatId, { text: 'آدرس صفحه را بفرست؛ مثلاً «/readpage https://example.com» یا «متن صفحه https://example.com».' });
    return;
  }
  const r = await browse.openPage(url);
  if (!r.ok) {
    await sendHtml(chatId, { text: r.blocked ? UI_TEXT.challengeHandoff : `صفحه باز نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  const text = (r.text || '').slice(0, 3000);
  await sendHtml(chatId, { text: `<b>▣ ${escapeHtml(r.title || url)}</b>\n${escapeHtml(r.url || url)}\n\n${escapeHtml(text)}${(r.text || '').length > 3000 ? '\n…(ادامه دارد)' : ''}\n\nمنبع: ${escapeHtml(r.url || url)} — ${live.tehranNow()}` });
}

// Config builders: devcontainer / env template / GitHub workflow.
// Real files, verified on disk before sending.
async function handleConfigCommand(chatId, userId, args) {
  const parts = (args || '').trim().split(/\s+/).filter(Boolean);
  const kind = (parts[0] || '').toLowerCase();
  const name = parts.slice(1).join(' ') || 'app';
  let content = '';
  let fileName = '';
  if (kind === 'devcontainer' || kind === 'دیوکانتنر') { content = dev.buildDevcontainer(name); fileName = 'devcontainer.json'; }
  else if (kind === 'env' || kind === 'ای‌ان‌وی') { content = dev.buildEnvTemplate(); fileName = '.env.example'; }
  else if (kind === 'workflow' || kind === 'ورک‌فلو') { content = dev.buildGithubWorkflow(name); fileName = 'ci.yml'; }
  else {
    await sendHtml(chatId, { text: 'پیکربندی را این‌طور بگو: «/config devcontainer <نام>» یا «/config env» یا «/config workflow <نام>».' });
    return;
  }
  const outPath = path.join(os.tmpdir(), `mini-hermes-config-${Date.now()}-${fileName}`);
  fs.writeFileSync(outPath, content, 'utf8');
  const v = await work.verifyFile(outPath);
  await sendTelegramFile('sendDocument', chatId, outPath, fileName, `پیکربندی ساخته شد: ${fileName} — ${v.bytes} بایت، ${v.lines} خط.`);
  try { fs.unlinkSync(outPath); } catch { /* ignore */ }
}

// arXiv preprints + PubMed medical papers — the two research sources
// that were implemented but never reachable from the bot.
async function handleArxivCommand(chatId, userId, query) {
  const q = (query || '').trim();
  if (!q) { await sendHtml(chatId, { text: 'موضوع پیش‌چاپ را بنویس؛ مثلاً «/arxiv یادگیری ماشین».' }); return; }
  const r = await knowledge.searchArxiv(q);
  if (!r.ok || !r.papers || !r.papers.length) {
    await sendHtml(chatId, { text: `در arXiv چیزی پیدا نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  const lines = [`<b>✦ پیش‌چاپ — ${escapeHtml(q)} (arXiv):</b>`];
  for (const p of r.papers.slice(0, 5)) {
    lines.push(`• <b>${escapeHtml(p.title || '')}</b>\n  ${escapeHtml((p.authors || []).join('، '))}${p.year ? ` — ${p.year}` : ''}${p.url ? `\n  ${escapeHtml(p.url)}` : ''}`);
  }
  lines.push(`\nمنبع: arXiv — ${live.tehranNow()}`);
  await sendHtml(chatId, { text: lines.join('\n') });
}

async function handlePubMedCommand(chatId, userId, query) {
  const q = (query || '').trim();
  if (!q) { await sendHtml(chatId, { text: 'موضوع مقاله‌ی پزشکی را بنویس؛ مثلاً «/pubmed diabetes».' }); return; }
  const r = await knowledge.searchPubMed(q);
  if (!r.ok || !r.papers || !r.papers.length) {
    await sendHtml(chatId, { text: `در PubMed چیزی پیدا نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  const lines = [`<b>✦ مقاله‌ی پزشکی — ${escapeHtml(q)} (PubMed):</b>`];
  for (const p of r.papers.slice(0, 5)) {
    lines.push(`• <b>${escapeHtml(p.title || '')}</b>\n  ${escapeHtml((p.authors || []).join('، '))}${p.year ? ` — ${p.year}` : ''}${p.venue ? ` — ${escapeHtml(p.venue)}` : ''}${p.url ? `\n  ${escapeHtml(p.url)}` : ''}`);
  }
  lines.push(`\nمنبع: PubMed — ${live.tehranNow()}`);
  lines.push(UI_TEXT.medicalDisclaimer);
  await sendHtml(chatId, { text: lines.join('\n') });
}

async function handleDownloadCommand(chatId, userId, args) {
  const url = ((args || '').trim().match(/https?:\/\/\S+/) || [])[0] || '';
  if (!url) {
    await sendHtml(chatId, { text: 'آدرس ویدیو یا صدا را بفرست؛ مثلاً «/download https://...». فقط منبع قانونی — فایل دارای کپی‌رایت از منبع غیرقانونی نمی‌گیرم.' });
    return;
  }
  const audioOnly = /صدا|صوتی|\.mp3\b/i.test(args || '');
  const outDir = path.join(os.tmpdir(), `mini-hermes-dl-${Date.now()}`);
  // Umbrella 00:12 — live status: one status message, edited in place,
  // with a real Stop button. yt-dlp has no abort signal, so a stop
  // marks the task cancelled and the finished file is dropped + cleaned
  // (nothing is delivered after a stop). Per-user guard like skill runs.
  if (runningTasks.has(userId)) {
    await sendHtml(chatId, { text: 'یک کار در حال اجراست؛ اول آن را با /cancel لغو کن.' });
    return;
  }
  let host = '';
  try { host = new URL(url).hostname; } catch { host = ''; }
  const live = liveStatus.startLiveTask({
    send: async (text, replyMarkup) => tg('sendMessage', { chat_id: chatId, text, reply_markup: replyMarkup }),
    edit: async (messageId, text, replyMarkup) => { await editTaskMessage({ chatId, messageId }, text, replyMarkup); },
  }, { id: `t${Date.now()}-${++taskCounter}`, chatId, userId, label: 'دانلود', phase: 'downloading', detail: host });
  runningTasks.set(userId, live.task);
  await live.ready;
  const r = await media.downloadMedia(url, outDir, { audioOnly });
  runningTasks.delete(userId);
  if (live.cancelled) {
    try { fs.rmSync(outDir, { recursive: true, force: true }); } catch { /* ignore */ }
    return;
  }
  if (!r.ok) {
    await live.finish(`دانلود نشد: ${escapeHtml(r.error || '')}`);
    try { fs.rmSync(outDir, { recursive: true, force: true }); } catch { /* ignore */ }
    return;
  }
  const file = r.out;
  const name = path.basename(file);
  const ext = name.split('.').pop().toLowerCase();
  const method = ['mp4', 'mkv', 'webm', 'mov'].includes(ext) ? 'sendVideo'
    : ['mp3', 'm4a', 'ogg', 'wav', 'flac'].includes(ext) ? 'sendAudio' : 'sendDocument';
  const dur = r.info && r.info.duration_sec ? ` — ${Math.round(r.info.duration_sec)} ثانیه` : '';
  const size = r.info && r.info.size_bytes ? `${r.info.size_bytes} بایت` : 'حجم نامشخص';
  await sendTelegramFile(method, chatId, file, name, `دانلود شد: ${name} — ${size}${dur}`);
  await live.finish(`دانلود شد: ${name} — ${size}${dur}`);
  try { fs.rmSync(outDir, { recursive: true, force: true }); } catch { /* ignore */ }
}

async function handleImageCommand(chatId, userId, args) {
  const prompt = (args || '').trim();
  if (!prompt) {
    await sendHtml(chatId, { text: 'موضوع عکس را بگو؛ مثلاً «/image گربه‌ای روی بام تهران».' });
    return;
  }
  const outPath = path.join(os.tmpdir(), `mini-hermes-img-${Date.now()}.jpg`);
  // Umbrella 00:12 — live status, same pattern as /download: one status
  // message edited in place with a real Stop button; a stopped
  // generation delivers nothing (the file is dropped + cleaned).
  if (runningTasks.has(userId)) {
    await sendHtml(chatId, { text: 'یک کار در حال اجراست؛ اول آن را با /cancel لغو کن.' });
    return;
  }
  const live = liveStatus.startLiveTask({
    send: async (text, replyMarkup) => tg('sendMessage', { chat_id: chatId, text, reply_markup: replyMarkup }),
    edit: async (messageId, text, replyMarkup) => { await editTaskMessage({ chatId, messageId }, text, replyMarkup); },
  }, { id: `t${Date.now()}-${++taskCounter}`, chatId, userId, label: 'ساخت عکس', phase: 'generating', detail: prompt.slice(0, 60) });
  runningTasks.set(userId, live.task);
  await live.ready;
  const r = await media.generateImage(prompt, outPath);
  runningTasks.delete(userId);
  if (live.cancelled) {
    try { fs.unlinkSync(outPath); } catch { /* ignore */ }
    return;
  }
  if (!r.ok) {
    await live.finish(`ساخت عکس نشد: ${escapeHtml(r.error || '')}`);
    return;
  }
  await sendTelegramFile('sendPhoto', chatId, outPath, 'image.jpg',
    `عکس ساخته شد: «${prompt}» — ${r.verified.bytes} بایت (Pollinations، بدون کلید).`);
  await live.finish(`عکس ساخته شد: «${prompt}» — ${r.verified.bytes} بایت.`);
  try { fs.unlinkSync(outPath); } catch { /* ignore */ }
}

async function handleRemindCommand(chatId, userId, args) {
  const m = (args || '').trim().match(/^([\d۰-۹]+)\s+([\s\S]+)$/);
  if (!m) {
    await sendHtml(chatId, { text: 'یادآوری را این‌طور بگو: «/remind ۳۰ تماس با سارا» — عدد یعنی دقیقه (۱ تا ۱۰۰۸۰).' });
    return;
  }
  const minutes = Number(faDigitsToEn(m[1]));
  const r = scheduler.addReminder(userId, chatId, m[2].trim(), minutes);
  if (!r.ok) {
    await sendHtml(chatId, { text: `یادآوری ثبت نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  await sendHtml(chatId, { text: `یادآوری ثبت شد: «${escapeHtml(m[2].trim())}» — ${minutes} دقیقه‌ی دیگر. شناسه: ${r.id}\nربات فقط وقتی بیدار است یادآوری می‌فرستد؛ اگر کداسپیس خواب باشد، یادآوری نمی‌رسد.` });
}

async function handleRemindersCommand(chatId, userId) {
  const list = scheduler.listReminders(userId);
  if (!list.length) {
    await sendHtml(chatId, { text: 'یادآوری فعالی نیست. با «/remind ۳۰ متن» یکی بساز.' });
    return;
  }
  const lines = list.map((r) => `• ${escapeHtml(r.text)} — ${Math.max(1, Math.round((r.at - Date.now()) / 60000))} دقیقه‌ی دیگر (شناسه: ${r.id})`);
  await sendHtml(chatId, { text: `یادآوری‌های فعال:\n${lines.join('\n')}\nلغو: /cancelremind <شناسه>` });
}

async function handleCancelRemindCommand(chatId, userId, args) {
  const id = (args || '').trim().split(/\s+/)[0] || '';
  const r = scheduler.cancelReminder(userId, id);
  await sendHtml(chatId, { text: r.ok ? `یادآوری «${escapeHtml(r.removed.text)}» لغو شد.` : `لغو نشد: ${escapeHtml(r.error || '')}` });
}

async function handleNoteCommand(chatId, userId, args) {
  const text = (args || '').trim();
  if (!text) {
    await sendHtml(chatId, { text: 'متن یادداشت را بگو؛ مثلاً «/note خرید: شیر و نان».' });
    return;
  }
  scheduler.addNote(userId, text);
  await sendHtml(chatId, { text: `یادداشت ذخیره شد: «${escapeHtml(text)}».` });
}

async function handleNotesCommand(chatId, userId) {
  const list = scheduler.listNotes(userId);
  if (!list.length) {
    await sendHtml(chatId, { text: 'یادداشتی نیست.' });
    return;
  }
  const lines = list.slice(-20).map((n) => `• ${escapeHtml(n.text)} — ${escapeHtml(n.at || '')}`);
  await sendHtml(chatId, { text: `یادداشت‌ها:\n${lines.join('\n')}` });
}

async function handleWatchCommand(chatId, userId, args) {
  const url = ((args || '').trim().match(/https?:\/\/\S+/) || [])[0] || '';
  if (!url) {
    await sendHtml(chatId, { text: 'آدرس صفحه را بفرست؛ مثلاً «/watch https://example.com». هر ۳۰ دقیقه چک می‌کنم و فقط وقتی صفحه عوض شد خبر می‌دهم.' });
    return;
  }
  const kind = /قیمت|price/i.test(args || '') ? 'price' : 'page';
  const r = scheduler.addWatcher(userId, chatId, kind, url, url);
  if (!r.ok) {
    await sendHtml(chatId, { text: `دیده‌بان ثبت نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  await sendHtml(chatId, { text: kind === 'price'
    ? `دیده‌بان قیمت ثبت شد: ${escapeHtml(url)} (شناسه: ${r.id}) — هر ۳۰ دقیقه عدد صفحه را چک می‌کنم و فقط وقتی قیمت عوض شد خبر می‌دهم. دیده‌بان فقط وقتی ربات بیدار است کار می‌کند.`
    : `دیده‌بان ثبت شد: ${escapeHtml(url)} (شناسه: ${r.id}) — هر ۳۰ دقیقه چک می‌شود و فقط روی تغییر واقعی خبر می‌دهم. دیده‌بان فقط وقتی ربات بیدار است کار می‌کند.` });
}

async function handleWatchersCommand(chatId, userId) {
  const list = scheduler.listWatchers(userId);
  if (!list.length) {
    await sendHtml(chatId, { text: 'دیده‌بانی نیست. با «/watch <آدرس>» یکی بساز.' });
    return;
  }
  const lines = list.map((w) => `• ${escapeHtml(w.label)} (${w.kind}) — شناسه: ${w.id}`);
  await sendHtml(chatId, { text: `دیده‌بان‌ها:\n${lines.join('\n')}\nحذف: /unwatch <شناسه>` });
}

async function handleUnwatchCommand(chatId, userId, args) {
  const id = (args || '').trim().split(/\s+/)[0] || '';
  const r = scheduler.removeWatcher(userId, id);
  await sendHtml(chatId, { text: r.ok ? 'دیده‌بان حذف شد.' : `حذف نشد: ${escapeHtml(r.error || '')}` });
}

async function handleWatchlistCommand(chatId, userId, args) {
  const parts = (args || '').trim().split(/\s+/).filter(Boolean);
  const sub = (parts[0] || 'list').toLowerCase();
  if (sub === 'list' || !parts.length) {
    const list = watchlistMod.list(userId);
    if (!list.length) {
      await sendHtml(chatId, { text: 'فهرست تماشا خالی است. با «/watchlist add نام فیلم» اضافه کن.' });
      return;
    }
    const lines = list.map((w) => `• ${escapeHtml(w.title)}${w.year ? ` (${w.year})` : ''}${w.watched ? ' — دیده شده' : ''}`);
    await sendHtml(chatId, { text: `فهرست تماشا:\n${lines.join('\n')}` });
    return;
  }
  if (sub === 'add') {
    const title = parts.slice(1).join(' ');
    if (!title) {
      await sendHtml(chatId, { text: 'نام فیلم یا سریال را بگو؛ مثلاً «/watchlist add Dune».' });
      return;
    }
    // Verify against TMDB first (never invent an id); if TMDB does not
    // know it, add the user's own title anyway and say so plainly.
    const found = await knowledge.tmdbSearchMovie(title);
    const top = found.ok && found.results[0] ? found.results[0] : null;
    const r = watchlistMod.add(userId, { title: top ? top.title : title, tmdbId: top ? top.id : null, year: top ? top.year : null, kind: 'movie' });
    if (!r.ok) {
      await sendHtml(chatId, { text: `اضافه نشد: ${escapeHtml(r.error || '')}` });
      return;
    }
    await sendHtml(chatId, { text: top
      ? `«${escapeHtml(top.title)}»${top.year ? ` (${top.year})` : ''} به فهرست تماشا اضافه شد (TMDB).`
      : `«${escapeHtml(title)}» به فهرست تماشا اضافه شد — در TMDB پیدا نشد، بدون شناسه ثبت شد.` });
    return;
  }
  if (sub === 'done') {
    const title = parts.slice(1).join(' ');
    const r = watchlistMod.markWatched(userId, title, true);
    await sendHtml(chatId, { text: r.ok ? `«${escapeHtml(title)}» دیده شده علامت خورد.` : `نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  if (sub === 'del' || sub === 'remove') {
    const title = parts.slice(1).join(' ');
    const r = watchlistMod.remove(userId, title);
    await sendHtml(chatId, { text: r.ok ? `«${escapeHtml(title)}» از فهرست تماشا حذف شد.` : `نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  await sendHtml(chatId, { text: 'فهرست تماشا: /watchlist — /watchlist add <نام> — /watchlist done <نام> — /watchlist del <نام>' });
}

async function handleDateCommand(chatId, userId, args) {
  const raw = faDigitsToEn((args || '').trim());
  const m = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!m) {
    const now = new Date();
    const j = dates.gregorianToJalali(now);
    await sendHtml(chatId, { text: `امروز: ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} میلادی — ${j.day} ${j.monthName} ${j.year} جلالی.\nتبدیل تاریخ: «/date 2026-12-01» (میلادی به جلالی) یا «/date 1405-09-10» (جلالی به میلادی).` });
    return;
  }
  const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
  if (y > 1500) {
    const j = dates.gregorianToJalali(new Date(y, mo - 1, d));
    await sendHtml(chatId, { text: `${y}-${mo}-${d} میلادی = ${j.day} ${j.monthName} ${j.year} جلالی.` });
  } else {
    const g = dates.jalaliToGregorian(y, mo, d);
    await sendHtml(chatId, { text: `${y}-${mo}-${d} جلالی = ${g.year}-${g.month}-${g.day} میلادی (${g.monthName}).` });
  }
}

async function handlePlaceCommand(chatId, userId, args) {
  const q = (args || '').trim();
  if (!q) {
    await sendHtml(chatId, { text: 'نام مکان را بگو؛ مثلاً «/place میدان آزادی تهران».' });
    return;
  }
  const r = await live.searchPlaces(q);
  if (!r.ok) {
    await sendHtml(chatId, { text: `مکان پیدا نشد: ${escapeHtml(r.error || '')} (منبع: ${r.source || 'Nominatim'})` });
    return;
  }
  const lines = r.places.slice(0, 5).map((p) => `• ${escapeHtml(p.name)}\n  ${p.lat}، ${p.lon}${p.type ? ` — ${escapeHtml(p.type)}` : ''}`);
  await sendHtml(chatId, { text: `مکان‌ها (${r.source}):\n${lines.join('\n')}` });
}

async function handleSpeakCommand(chatId, userId, args) {
  const text = (args || '').trim();
  if (!text) {
    await sendHtml(chatId, { text: 'متن را بگو تا بخوانمش؛ مثلاً «/speak سلام دنیا».' });
    return;
  }
  const outPath = path.join(os.tmpdir(), `mini-hermes-speak-${Date.now()}.wav`);
  const r = await audio.speakText(text, outPath, 'fa');
  if (!r.ok) {
    await sendHtml(chatId, { text: `خواندن بلند نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  await sendTelegramFile('sendVoice', chatId, outPath, 'speak.wav',
    `خوانده شد (${r.verified.bytes} بایت). ${r.note || ''}`);
  try { fs.unlinkSync(outPath); } catch { /* ignore */ }
}

async function handleApitapCommand(chatId, userId, args) {
  const parts = (args || '').trim().split(/\s+/).filter(Boolean);
  const sub = (parts[0] || '').toLowerCase();
  if (sub === 'discover') {
    const url = parts[1] || '';
    const outDir = path.join(os.tmpdir(), `mini-hermes-apitap-${Date.now()}`);
    const r = await apitap.discover(url, outDir);
    if (!r.ok) {
      await sendHtml(chatId, { text: `ApiTap نشد: ${escapeHtml(r.error || '')}` });
      return;
    }
    await sendHtml(chatId, { text: `ApiTap سایت را بررسی کرد و این مهارت‌ها را ساخت:\n${r.skills.map((s) => `• ${escapeHtml(s)}`).join('\n')}\nپوشه: ${escapeHtml(r.outDir)}` });
    return;
  }
  if (sub === 'replay') {
    const skillPath = parts[1] || '';
    const r = await apitap.replay(skillPath, null);
    await sendHtml(chatId, { text: r.ok ? `ApiTap اجرا شد:\n${escapeHtml(r.output || '')}` : `ApiTap نشد: ${escapeHtml(r.error || '')}` });
    return;
  }
  await sendHtml(chatId, { text: 'ApiTap (مهارت ۱۳۱): «/apitap discover <آدرس>» برای بررسی یک سایت و ساخت فایل مهارت، یا «/apitap replay <مسیر فایل مهارت>».' });
}

async function handleWhoisCommand(chatId, userId, args) {
  const domain = ((args || '').trim().split(/\s+/)[0] || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    await sendHtml(chatId, { text: 'دامنه را بگو؛ مثلاً «/whois example.com».' });
    return;
  }
  const ok = await new Promise((resolve) => {
    execFile('whois', [domain], { timeout: 20000, maxBuffer: 512 * 1024 }, (err, stdout) => {
      if (err && !stdout) { resolve(null); return; }
      resolve(String(stdout || ''));
    });
  });
  if (ok === null) {
    await sendHtml(chatId, { text: 'whois نصب نیست یا جواب نداد؛ با setup-media-tools.sh نصبش کن.' });
    return;
  }
  const lines = ok.split('\n').filter((l) => /registrar|creation|expir|status|name server|registrant/i.test(l)).slice(0, 15);
  await sendHtml(chatId, { text: lines.length ? `دامنه ${escapeHtml(domain)}:\n${escapeHtml(lines.join('\n')).slice(0, 3000)}` : `برای ${escapeHtml(domain)} اطلاعاتی برنگشت.` });
}

// ---------------------------------------------------------------------------
// Callback queries (inline buttons)
// ---------------------------------------------------------------------------

// Generic gate executor (approval gate 2026-12-02 00:20): re-run the
// recorded skill with confirmed:true — one approval = one run, via
// runSkillLive (live status + real Stop included). Delivery is the
// /skill rule: a produced file is SENT, else the card is edited in
// place with the result or the honest error. Shared by the تایید
// button branch and the "تایید" text branch in handleTrigger.
async function executeConfirmedSkill(p) {
  const live = await runSkillLive(p.chatId, p.userId, p.skillName, { ...(p.skillArgs || {}), confirmed: true });
  if (!live || live.cancelled) return;
  const { r: r2, statusMsg: statusMsg2 } = live;
  const finish2 = async (text) => {
    if (statusMsg2) await editHtml(p.chatId, statusMsg2, text);
    else await editHtml(p.chatId, p.messageId, text);
  };
  if (!r2.ok) {
    await finish2(`مهارت «${escapeHtml(p.skillName)}» خطا داد: ${escapeHtml(r2.error || '')}`);
    return;
  }
  if (typeof r2.out === 'string' && fs.existsSync(r2.out)) {
    const ext2 = (r2.out.split('.').pop() || '').toLowerCase();
    const method2 = ext2 === 'jpg' || ext2 === 'jpeg' || ext2 === 'png' ? 'sendPhoto'
      : ext2 === 'mp4' || ext2 === 'mov' ? 'sendVideo'
      : ext2 === 'mp3' ? 'sendAudio' : 'sendDocument';
    const caption2 = `${p.skillName}: فایل فرستاده شد.`;
    await sendTelegramFile(method2, p.chatId, r2.out, path.basename(r2.out), caption2);
    await finish2(escapeHtml(caption2));
    return;
  }
  await finish2(`${escapeHtml(p.skillName)}: ${escapeHtml(r2.output || JSON.stringify(r2))}`);
}

const seenCallbacks = new Set();

async function handleCallbackQuery(cb) {
  if (!cb.from || !ALLOWED_USERS.has(cb.from.id)) return; // allowlist only
  if (seenCallbacks.has(cb.id)) return; // duplicate callback
  seenCallbacks.add(cb.id);
  if (seenCallbacks.size > 200) seenCallbacks.delete(seenCallbacks.values().next().value);
  // Answer instantly — no button ever hangs with a spinner.
  try {
    await tg('answerCallbackQuery', { callback_query_id: cb.id });
  } catch (err) {
    console.log('[mini-hermes] answerCallbackQuery failed:', err.message);
  }
  const data = cb.data || '';
  const msg = cb.message;
  if (!msg) return;
  const chatId = msg.chat.id;
  const userId = cb.from.id;
  const parts = data.split(':');
  const fakeMsg = (text) => ({ chat: msg.chat, from: cb.from, message_id: msg.message_id, text });
  const fakeHit = (text) => ({ msg: fakeMsg(text), text, isFile: false, isOwner: userId === OWNER_ID, granted: null });

  // Welcome-card toggle: expand/collapse the capability list in place.
  if (data === 'welcome:toggle') {
    const expanded = !(msg.text || '').includes('∧');
    await editHtml(chatId, msg.message_id,
      expanded ? UI_TEXT.welcomeExpanded : UI_TEXT.welcomeCollapsed,
      welcomeKeyboard(expanded));
    return;
  }
  // Dismiss: remove the keyboard, keep the text.
  if (data === 'dismiss') {
    if (!msg.text) return;
    await editHtml(chatId, msg.message_id, msg.text, { inline_keyboard: [] });
    return;
  }
  // Run a local command from a next-step button — EDIT the same
  // message (v3 edit-in-place), never a new one.
  if (parts[0] === 'cmd') {
    await handleLocalCommand(fakeMsg(`/${parts[1]}`), parts[1], '', { editMessageId: msg.message_id });
    return;
  }
  // Quick actions on a chat answer: the new answer EDITS the same
  // message (v3 edit-in-place), never a new one.
  if (parts[0] === 'quick') {
    const last = lastAiAnswer.get(userId) || '';
    // v4.1: with no previous AI answer there is no topic — never send
    // an empty prompt to the model (it hallucinates on nothing).
    if (!last) {
      await editHtml(chatId, msg.message_id, 'اول یک سوال بپرس تا چیزی برای خلاصه یا ترجمه باشد.', backHomeKeyboard());
      return;
    }
    const prompt = parts[1] === 'summarise' ? `خلاصه کن: ${last}`
      : parts[1] === 'translate' ? `این متن را به انگلیسی ترجمه کن: ${last}`
      : `سه ایده‌ی مرتبط با این موضوع بده: ${last}`;
    const hit = fakeHit(prompt);
    hit.editMessageId = msg.message_id;
    await handleTrigger(hit);
    return;
  }
  // Retry / restart the last user text.
  if (parts[0] === 'retry' && parts[1] === 'ai') {
    const last = lastUserText.get(userId);
    if (!last) return;
    await handleTrigger(fakeHit(last));
    return;
  }
  if (parts[0] === 'retry' && parts[1] === 'scan') {
    await startScanTask(fakeMsg('/scan'));
    return;
  }
  // File actions on the user's current working file.
  if (parts[0] === 'file') {
    const f = lastFile.get(userId);
    if (!f) {
      await sendHtml(chatId, { text: 'فایل فعلی پیدا نشد؛ دوباره بفرست.' });
      return;
    }
    if (parts[1] === 'fix') { await fixSrtFile(userId, chatId, f); return; }
    if (parts[1] === 'sync') { await syncSrtFile(userId, chatId, f); return; }
    if (parts[1] === 'gif') { await makeGifFlow(userId, chatId, f, ''); return; }
    return;
  }
  // v3 menu: every screen edits the SAME message (panel stack with
  // Back / Home). New message only when a step genuinely needs one.
  if (parts[0] === 'menu') {
    const key = parts[1];
    // v6.4: menu:back is the old Back callback (cached keyboards) —
    // same behavior as nav:back (pop on the panel message, peek
    // elsewhere). Both go through navBack.
    if (key === 'back') { await navBack(chatId, msg.message_id, userId); return; }
    if (key === 'home') { await panelHome(chatId, msg.message_id, userId); return; }
    if (key === 'new') {
      clearUserContext(userId);
      lastFile.delete(userId);
      lastGame.delete(userId);
      for (const k of [...lastMovieSearch.keys()]) if (k.endsWith(`:${userId}`)) lastMovieSearch.delete(k);
      pendingGif.delete(userId);
      nav.resetToHome(chatId);
      await editHtml(chatId, msg.message_id, UI_TEXT.newChatDone, mainMenuKeyboard());
      return;
    }
    if (key === 'cat') {
      // Batch K port: skill category submenu (menu:cat:<key>).
      const catKey = parts[2] || '';
      await showPanel(chatId, msg.message_id, `cat:${catKey}:0`, userId);
      return;
    }
    await showPanel(chatId, msg.message_id, key, userId);
    return;
  }
  // v6.4 Back: nav:back pops the stack on the panel message and
  // peeks (no pop) on any other message; nav:back:task:<id> stops
  // that task first so a ticking status edit never fights the Back
  // render. Always edits the SAME message — never a new one.
  if (parts[0] === 'nav' && parts[1] === 'back') {
    if (parts[2] === 'task' && parts[3]) cancelTaskById(parts[3], userId, { silent: true });
    await navBack(chatId, msg.message_id, userId);
    return;
  }
  // Batch K port — grouped help sections (help:sec:<key>): edit the
  // same panel to that section's commands only.
  if (parts[0] === 'help' && parts[1] === 'sec') {
    await showPanel(chatId, msg.message_id, `helpsec:${parts[2] || ''}`, userId);
    return;
  }
  // Batch K port — category pagination (pg:<cat>:<n>): edit the same
  // panel to that page of the category.
  if (parts[0] === 'pg') {
    await showPanel(chatId, msg.message_id, `cat:${parts[1] || ''}:${Number(parts[2]) || 0}`, userId);
    return;
  }
  // Batch K port — skill tap (sk:<name>): Vega idea-2 mode activation
  // as its own message (skill ready + name + exactly what to send
  // next), then the skill waits for the next message as its input.
  // The callback was already answered above, before this slow work.
  if (parts[0] === 'sk') {
    const name = parts.slice(1).join(':');
    const entry = SKILLS.list.find((s) => s.name === name);
    if (!entry) return;
    const cat = presentation.CATEGORIES.find((c) => c.skills.includes(name));
    const act = presentation.skillActivationText(name, entry.description, cat ? cat.key : null);
    pendingSkill.set(userId, { name, category: cat ? cat.key : null, chatId });
    await sendHtml(chatId, { text: act.text });
    return;
  }
  // Live one-tap actions: dollar / weather / news — edit the panel.
  if (parts[0] === 'live') {
    if (parts[1] === 'dollar') {
      // v4: the currency button ASKS which currency instead of serving
      // a fixed dollar price. The next message is the currency.
      awaitingCurrency.add(userId);
      await editHtml(chatId, msg.message_id, UI_TEXT.currencyAsk, backHomeKeyboard());
      return;
    }
    if (parts[1] === 'weather') {
      const city = parts.slice(2).join(':');
      if (!city) {
        // v4: the weather button ASKS for the city instead of serving
        // a fixed default. The next message is the city name.
        awaitingWeatherCity.add(userId);
        await editHtml(chatId, msg.message_id, UI_TEXT.weatherAskCity, backHomeKeyboard());
        return;
      }
      await handleLiveWeather(chatId, userId, city, msg.message_id);
      return;
    }
    if (parts[1] === 'news') { await handleLiveNews(chatId, userId, '', msg.message_id); return; }
    return;
  }
  // Browser controls (photo message): continue / stop / open / sessions.
  // NOTE: the photo buttons send `browser:*` while the browser-panel
  // buttons send `browse:*` — both prefixes route here.
  if (parts[0] === 'browse' || parts[0] === 'browser') {
    if (parts[1] === 'continue') { await browserStep(chatId, userId, 'ادامه بده'); return; }
    if (parts[1] === 'stop') { await stopBrowserSession(chatId, userId); return; }
    if (parts[1] === 'open') {
      awaitingBrowserUrl.add(userId);
      await editHtml(chatId, msg.message_id, UI_TEXT.browserAskUrl, backHomeKeyboard());
      return;
    }
    if (parts[1] === 'sessions') {
      const list = browse.listSessions();
      await editHtml(chatId, msg.message_id,
        list.length ? `نشست‌های ذخیره‌شده:\n${list.map((s) => `• ${escapeHtml(s.site)} — ${escapeHtml(s.savedAt || '')}`).join('\n')}` : 'نشست ذخیره‌شده‌ای نیست.',
        backHomeKeyboard());
      return;
    }
    return;
  }
  // Accounts: login start / saved sessions list.
  if (parts[0] === 'login') {
    if (parts[1] === 'start') { await startLoginFlow(chatId, userId, ''); return; }
    if (parts[1] === 'sessions') {
      const list = browse.listSessions();
      await editHtml(chatId, msg.message_id,
        list.length ? `نشست‌های ذخیره‌شده:\n${list.map((s) => `• ${escapeHtml(s.site)} — ${escapeHtml(s.savedAt || '')}`).join('\n')}` : 'نشست ذخیره‌شده‌ای نیست.',
        backHomeKeyboard());
      return;
    }
    return;
  }
  // v4 — userbot: in-chat login + tool install (self-healing).
  if (parts[0] === 'userbot') {
    if (parts[1] === 'login') {
      awaitingUserbotLogin.set(userId, { step: 'phone' });
      await editHtml(chatId, msg.message_id, UI_TEXT.userbotAskPhone, backHomeKeyboard());
      return;
    }
    if (parts[1] === 'install') {
      await editHtml(chatId, msg.message_id, '▣ در حال نصب ابزارهای یوزربات…', backHomeKeyboard());
      const healed = await heal.healTool('Telethon', async () => {
        const env = await userbotEnv();
        if (!env || !env.telethon) throw new Error('Telethon نصب نیست');
        return { ok: true };
      }, async () => {
        await new Promise((resolve, reject) => {
          execFile('bash', [path.join(__dirname, 'scripts', 'install-userbot.sh')], { timeout: 300000 }, (err) => (err ? reject(err) : resolve()));
        });
      });
      const env2 = await userbotEnv();
      await editHtml(chatId, msg.message_id, `${escapeHtml(healed.detail)}${env2 ? `\nTelethon: ${env2.telethon ? 'نصب است' : 'نصب نیست'} — py-tgcalls: ${env2.pytgcalls ? 'نصب است' : 'نصب نیست'} — ffmpeg: ${env2.ffmpeg ? 'هست' : 'نیست'}` : ''}`, backHomeKeyboard());
      return;
    }
    return;
  }
  // v6.3 — telegram-mcp sidecar: read-only entries from the /userbot panel.
  if (parts[0] === 'mcp') {
    if (parts[1] === 'status') {
      const st = await mcpBridge.status();
      await editHtml(chatId, msg.message_id,
        st.up ? `سایدکار تلگرام روشن است (127.0.0.1:8765).\nابزارها: ${escapeHtml((st.tools || []).join(', ') || '—')}` : `سایدکار تلگرام روشن نیست.\n${escapeHtml(st.reason || '')}`,
        backHomeKeyboard());
      return;
    }
    if (parts[1] === 'dialogs') {
      const r = await mcpBridge.listDialogs(20);
      if (!r.ok) {
        await editHtml(chatId, msg.message_id, `گفت‌وگوها خوانده نشد: ${escapeHtml(r.error || '')}`, backHomeKeyboard());
        return;
      }
      const lines = ['<b>گفت‌وگوها:</b>'];
      for (const d of (r.dialogs || []).slice(0, 20)) {
        lines.push(`• ${escapeHtml(d.name || '')} (${d.id})${d.unread_count ? ` — ${d.unread_count} خوانده‌نشده` : ''}`);
      }
      if ((r.folders || []).length) {
        lines.push('', '<b>پوشه‌ها:</b>');
        for (const f of r.folders) lines.push(`• ${escapeHtml(f.title || '')} — ${f.dialog_count} گفت‌وگو`);
      }
      await editHtml(chatId, msg.message_id, lines.join('\n'), backHomeKeyboard());
      return;
    }
    return;
  }
  // Stream controls (group panel): start / pause / resume / stop / queue.
  if (parts[0] === 'stream') {
    const ctrl = streamControllerFor(chatId);
    if (parts[1] === 'start') {
      const file = lastFile.get(userId);
      if (!file) { await editHtml(chatId, msg.message_id, UI_TEXT.streamAskFile, streamKeyboard()); return; }
      const r = await ctrl.start(chatId, file.path, file.name);
      if (!r.ok && r.fallback === 'file') {
        await sendHtml(chatId, { text: UI_TEXT.streamFallbackFile });
        await sendTelegramFile(file.kind === 'video' ? 'sendVideo' : file.kind === 'audio' ? 'sendAudio' : 'sendDocument', chatId, file.path, file.name);
        return;
      }
      await editHtml(chatId, msg.message_id, r.ok ? streamStatusText(ctrl, chatId) : `پخش نشد: ${escapeHtml(r.error || '')}`, streamKeyboard());
      return;
    }
    if (parts[1] === 'pause') {
      // v4.1: an RTMP push has no pause — say so instead of a confusing
      // controller error.
      if (rtmpPushes.has(chatId)) {
        await editHtml(chatId, msg.message_id, '► پخش زنده‌ی RTMP توقف موقت ندارد؛ برای توقف، دکمه‌ی توقف را بزن.', streamKeyboard());
        return;
      }
      const r = await ctrl.pause();
      await editHtml(chatId, msg.message_id, r.ok ? streamStatusText(ctrl, chatId) : `متوقف نشد: ${escapeHtml(r.error || '')}`, streamKeyboard());
      return;
    }
    if (parts[1] === 'resume') {
      if (rtmpPushes.has(chatId)) {
        await editHtml(chatId, msg.message_id, '► پخش زنده‌ی RTMP در حال پخش است؛ توقف موقت ندارد.', streamKeyboard());
        return;
      }
      const r = await ctrl.resume();
      await editHtml(chatId, msg.message_id, r.ok ? streamStatusText(ctrl, chatId) : `ادامه نشد: ${escapeHtml(r.error || '')}`, streamKeyboard());
      return;
    }
    if (parts[1] === 'stop') {
      // v4.1: the same stop button ends an RTMP push too.
      const push = rtmpPushes.get(chatId);
      if (push) {
        streamMod.stopRtmpPush(push.id);
        rtmpPushes.delete(chatId);
        await editHtml(chatId, msg.message_id, `► پخش زنده متوقف شد.\nفایل: <code>${escapeHtml(push.title)}</code>`, streamKeyboard());
        return;
      }
      const r = await ctrl.stop();
      await editHtml(chatId, msg.message_id, r.ok ? streamStatusText(ctrl, chatId) : `توقف نشد: ${escapeHtml(r.error || '')}`, streamKeyboard());
      return;
    }
    if (parts[1] === 'queue') {
      await editHtml(chatId, msg.message_id, streamStatusText(ctrl, chatId), streamKeyboard());
      return;
    }
    return;
  }
  if (parts[0] === 'factory') {
    const hint = parts[1] === 'subtitle' ? UI_TEXT.factorySubtitleHint
      : parts[1] === 'translate' ? UI_TEXT.factoryTranslateHint
      : parts[1] === 'gif' ? UI_TEXT.factoryGifHint
      : UI_TEXT.factoryConvertHint;
    await editHtml(chatId, msg.message_id, hint, backHomeKeyboard());
    return;
  }
  if (parts[0] === 'tools' && parts[1] === 'terminal') {
    await editHtml(chatId, msg.message_id, UI_TEXT.terminalHint, backHomeKeyboard());
    return;
  }
  // Batch K port — smart pick (model:smart:best|fastest|cheapest):
  // pick live from the probe + measured latencies, set it, say the
  // pick + why in one line.
  if (parts[0] === 'model' && parts[1] === 'smart') {
    const kind = parts[2];
    if (!['best', 'fastest', 'cheapest'].includes(kind)) return;
    const r = applySmartPick(userId, kind);
    if (!r.ok) {
      await editHtml(chatId, msg.message_id, r.error, modelPickerKeyboard(userModel(userId)));
      return;
    }
    await editHtml(chatId, msg.message_id,
      `${r.text}\n<i>قبلاً:</i> <s>${escapeHtml(modelLabel(r.old))}</s>`,
      modelPickerKeyboard(r.model));
    return;
  }
  if (parts[0] === 'model' && parts[1] === 'set') {
    const wanted = parts.slice(2).join(':');
    const known = UI_TEXT.models.some((m) => m.id === wanted) || wanted === GEMINI_MODEL;
    if (!known) return;
    const old = userModel(userId);
    setUserModel(userId, wanted);
    await editHtml(chatId, msg.message_id,
      `${modelPickerText(wanted)}\n<i>قبلاً:</i> <s>${escapeHtml(modelLabel(old))}</s>`,
      modelPickerKeyboard(wanted));
    return;
  }
  if (parts[0] === 'grant' && parts[1] === 'revoke') {
    if (userId !== OWNER_ID) return;
    const key = parts.slice(2).join(':');
    if (persistentMemory.grants && persistentMemory.grants[key]) {
      delete persistentMemory.grants[key];
      savePersistentMemory();
      await editHtml(chatId, msg.message_id, 'دسترسی لغو شد.');
    }
    return;
  }
  if (parts[0] === 'confirm') {
    const p = pendingActions.get(parts[1]);
    if (!p) return; // already handled or expired
    if (p.userId !== userId) return; // only the asker may confirm
    if (parts[2] === 'edit') {
      if (p.kind === 'secret-store') {
        // Editing a label would mismatch the transient hold keyed by
        // the old label — treat edit as cancel and drop the hold.
        dmCredentials.cancelStore({ userId: p.userId, label: p.label || p.detail });
        pendingActions.delete(parts[1]);
        await editHtml(p.chatId, p.messageId, UI_TEXT.cancelled);
        return;
      }
      // Edit: ask for the corrected text; the next message replaces
      // the pending detail and the card is re-issued.
      awaitingEdit.set(userId, parts[1]);
      await editHtml(p.chatId, p.messageId,
        'متن درست را بفرست؛ کارت تایید دوباره ساخته می‌شود.',
        nav.ensureBack({ inline_keyboard: [[{ text: UI_TEXT.buttons.cancel, callback_data: `confirm:${parts[1]}:no` }]] }));
      return;
    }
    pendingActions.delete(parts[1]);
    if (parts[2] === 'no') {
      if (p.kind === 'secret-store') dmCredentials.cancelStore({ userId: p.userId, label: p.label || p.detail });
      await editHtml(p.chatId, p.messageId, UI_TEXT.cancelled);
      return;
    }
    if (p.kind === 'purchase') {
      // The gate: purchase is only PREPARED here, never charged — the
      // bot has no payment method of its own. requestPurchase refuses
      // without confirmed:true, which only this yes-branch passes.
      const r = browse.requestPurchase({ confirmed: true, amount: p.amount || p.detail, service: p.service || p.detail });
      await editHtml(p.chatId, p.messageId,
        r.ok ? `خرید آماده شد: ${escapeHtml(r.service)} — ${escapeHtml(String(r.amount))}\nپرداخت با روش پرداخت تو انجام می‌شود؛ تا روش پرداخت را نداده باشی، پولی جابه‌جا نمی‌شود.` : `خرید انجام نشد: ${escapeHtml(r.error || '')}`);
      return;
    }
    if (p.kind === 'clear-memory') {
      clearUserContext(p.userId);
      await editHtml(p.chatId, p.messageId, `${UI_TEXT.done}\nحافظه‌ی گفت‌وگوی تو پاک شد.`);
      return;
    }
    if (p.kind === 'file-delete') {
      // The path IS the detail, so card Edit stays in sync with the
      // target it deletes (the edit flow only rewrites p.detail).
      // deleteServerFile re-resolves inside the allowlisted root, so a
      // tampered callback cannot escape it.
      const del = skillsMod.deleteServerFile(p.detail, true);
      await editHtml(p.chatId, p.messageId,
        del.ok ? `حذف شد: <code>${escapeHtml(del.path)}</code> — ${del.size} بایت.` : `حذف نشد: ${escapeHtml(del.error || '')}`);
      return;
    }
    if (p.kind === 'secret-store') {
      // Gated credential store: the value was held transiently since
      // paste; only this تایید writes it durably (label-only reply).
      // The label lives in p.label (extra); p.detail is the card text.
      const done = dmCredentials.confirmStore({ userId: p.userId, label: p.label || p.detail });
      await editHtml(p.chatId, p.messageId,
        done.ok ? escapeHtml(done.note || 'ذخیره شد.') : `ذخیره نشد: ${escapeHtml(done.error || '')}`);
      return;
    }
    if (p.kind === 'skill-confirm') {
      await executeConfirmedSkill(p);
      return;
    }
    if (p.kind === 'game-build' || p.kind === 'site-build' || p.kind === 'doc-build') {
      // v6.1 single-confirm: the pending action was already deleted
      // above (one approval consumes it) — run the REAL build now.
      await executeProposalBuild(p);
      return;
    }
    return;
  }
  // v6.4: /cleanup list buttons — delete one item (cleanup:del:<name>)
  // or all (cleanup:all). Both only PROPOSE: the skill returns the
  // needsConfirm proposal and the generic تایید/لغو card path below
  // handles it — nothing is removed on the list tap alone. The target
  // is sliced off the raw data, never split on ':', because a file
  // name may itself contain ':'.
  if (parts[0] === 'cleanup') {
    const args = parts[1] === 'all'
      ? { action: 'delete-all' }
      : { action: 'delete', target: data.slice('cleanup:del:'.length) };
    const live = await runSkillLive(chatId, userId, 'cleanup-files', args);
    if (!live || live.cancelled) return;
    const { r, statusMsg } = live;
    const finish = async (text) => {
      if (statusMsg) await editHtml(chatId, statusMsg, text);
      else await sendHtml(chatId, { text });
    };
    if (!r.ok) {
      if (r.needsConfirm) {
        const kind = r.confirmKind || 'skill-confirm';
        const detail = r.confirmDetail || r.error || '';
        await finish('در انتظار تایید — کارت تایید پایین را ببین.');
        await createConfirm({ chat: { id: chatId }, from: { id: userId }, message_id: statusMsg }, kind, detail, { skillName: 'cleanup-files', skillArgs: r.confirmArgs || args });
        return;
      }
      await finish(`پاک‌سازی خطا داد: ${escapeHtml(r.error || '')}`);
      return;
    }
    await finish(`cleanup-files: ${escapeHtml(r.output || JSON.stringify(r))}`);
    return;
  }
  if (parts[0] === 'task') {
    const task = [...runningTasks.values(), ...aiTasks.values()].find((t) => t.id === parts[1]);
    if (!task || task.userId !== userId) return;
    if (parts[2] === 'stop') {
      task.cancelled = true;
      if (typeof task.abort === 'function') task.abort();
      await editTaskMessage(task, UI_TEXT.cancelled);
      return;
    }
    if (parts[2] === 'pause' && runningTasks.get(task.userId) === task) {
      task.paused = true;
      await editTaskMessage(task, `${task.lastText || ''}\nمتوقف موقت — برای ادامه، «ادامه» را بزن.`, taskControlKeyboard(task.id, true));
      return;
    }
    if (parts[2] === 'resume' && runningTasks.get(task.userId) === task) {
      task.paused = false;
      await editTaskMessage(task, task.lastText || UI_TEXT.progress('اسکن دیسک', 0, 'در حال ادامه…', 0), taskControlKeyboard(task.id, false));
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Gemini (OpenAI-compatible endpoint), with key rotation on auth/rate
// errors AND model fallback: the stronger default model first; if it
// fails on all keys (rate-limit/auth), fall back to the lite lane
// (GEMINI_FALLBACK_MODEL). The fallback is a lane, not a silent stay.
// v6.1 latency bound (user verdict: 18–28 s "connecting" hangs):
// the brain answers fast from a live model or fails fast with a plain
// message — never a long "connecting" silence. The lane order follows
// the latest probe verdict (probed-live primary first); the budget is
// the probed primary (both keys on 429/401 only) + ONE fallback
// model, then fail fast. The caller re-probes in the background, so
// the next call uses a live primary instead of hanging again.
// v6.4 failover-speed (user phone test 2026-12-05 22:07: a plain
// "سلام" took tens of seconds — "retry backoff (2/3)" at 15 s): the
// old 8 s first byte + 15 s budget let TWO hanging Gemini lanes eat
// the whole budget before the fallback lanes even started. Now 5 s
// first byte (a live Gemini streams its first byte in 1–3 s; the
// startup probe's full tiny answer took 5.3 s) and a 10 s total
// budget = primary + ONE fallback model, then fail fast to the
// non-Gemini lanes. One attempt per model, except a single
// same-model retry for a FAST 429/503/5xx on the primary (second
// key); a hang never retries the same model.
const FIRST_BYTE_MS = 5000;
const CALL_BUDGET_MS = 10000;
const MAX_CALL_ATTEMPTS = 3;

async function geminiStreamBody(messages, signal, model, opts = {}) {
  const keys = [GEMINI_API_KEY, GEMINI_API_KEY_2].filter(Boolean);
  const models = [];
  const pushModel = (m) => {
    if (m && !models.includes(m) && !DEAD_GEMINI_MODELS.includes(m) && !PROBE_DEAD.has(m)) models.push(m);
  };
  // Batch K port: opts.onRetry(attempt, total, err) is called on every
  // failed attempt so the caller can surface the retry-backoff line
  // in the status message instead of retrying silently.
  const noteRetry = () => {
    if (typeof opts.onRetry === 'function') {
      try { opts.onRetry(attempts, MAX_CALL_ATTEMPTS, lastErr); } catch { /* status only */ }
    }
  };
  if (model) pushModel(model);
  // v5: the startup probe's winner goes first — a probed-live strong model
  // beats the configured default when the default was 503/404 at probe time.
  else pushModel(PROBED_PRIMARY || GEMINI_MODEL);
  // v4.1: middle lane before lite — a 503 on the strong primary tries
  // the other full flash model before falling to the weak lite lane.
  pushModel(GEMINI_MID_MODEL);
  pushModel(GEMINI_FALLBACK_MODEL);
  let lastErr = new Error('GEMINI_API_KEY is not set');
  const startedAt = Date.now();
  const budgetLeft = () => CALL_BUDGET_MS - (Date.now() - startedAt);
  let attempts = 0;
  outer:
  for (let mi = 0; mi < models.length; mi++) {
    const m = models[mi];
    // Primary model: both keys (key rotation on 429/401). Fallback
    // models: first key only — the budget is for speed, not retries.
    const keyCount = mi === 0 ? keys.length : 1;
    for (let i = 0; i < keyCount; i++) {
      if (attempts >= MAX_CALL_ATTEMPTS || budgetLeft() <= 0) break outer;
      attempts++;
      const timeoutMs = Math.max(1000, Math.min(FIRST_BYTE_MS, budgetLeft()));
      const ctrl = new AbortController();
      const onCallerAbort = () => ctrl.abort();
      if (signal) signal.addEventListener('abort', onCallerAbort, { once: true });
      const firstByteTimer = setTimeout(() => ctrl.abort(), timeoutMs);
      let res;
      try {
        res = await fetch(`${GEMINI_BASE_URL}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${keys[i]}`,
          },
          body: JSON.stringify({ model: m, messages, stream: true }),
          signal: ctrl.signal,
        });
      } catch (err) {
        clearTimeout(firstByteTimer);
        if (signal) signal.removeEventListener('abort', onCallerAbort);
        lastErr = err.name === 'AbortError' && !(signal && signal.aborted)
          ? new Error(`Gemini HTTP timeout (${Math.round(timeoutMs / 1000)}s, ${m})`) : err;
        // A timeout on this lane: the second key on the same dead lane
        // would hang the same way — move to the next model.
        noteRetry();
        break;
      }
      clearTimeout(firstByteTimer);
      if (signal) signal.removeEventListener('abort', onCallerAbort);
      if (res.ok) {
        const isJson = (res.headers.get('content-type') || '').includes('application/json');
        // Batch K port: return the winning model + first-byte latency
        // so the caller can record it for the smart pick.
        return { stream: res.body, isJson, model: m, ms: Date.now() - startedAt };
      }
      lastErr = new Error(`Gemini HTTP ${res.status}`);
      noteRetry();
      if (res.status === 404) {
        // Retired by Google: remember it for this boot, never primary.
        PROBE_DEAD.add(m);
        break; // next model
      }
      // 401/403: worth the second key (keys differ). A FAST overload
      // error (429/503/5xx that came back as a response) gets exactly
      // ONE same-model retry on the primary (second key) — overload
      // clears in a second or two, so one quick retry can save the
      // call and a transient 503 followed by success still answers
      // from the primary. Any further failure moves to the next
      // model: the same model is never retried twice, and the
      // fallback lanes start instead of a third Gemini retry.
      if ((res.status === 401 || res.status === 403) && i + 1 < keyCount) continue;
      if (mi === 0 && i + 1 < keyCount && (res.status === 429 || res.status >= 500)) continue;
      break; // next model
    }
  }
  throw lastErr;
}

// v6.4: non-Gemini fallback for the chat path — tried ONLY after every
// Gemini lane in geminiStreamBody has failed. Order: MegaSeek →
// TokenRouter → Groq → FreeModel → LiteRouter → Gonka → OpenRouter →
// Inception → OneAI (aifallback) → Pollinations (no key) → BlockRun
// (no key, LAST). Returns { ok, text, lane, tried } or
// { ok:false, tried, lanesConfigured } naming each lane and its failure
// — never an invented answer.
async function tryFallbackLanes(messages, opts = {}) {
  const tried = [];
  const timeoutMs = opts.timeoutMs || 45000;
  // v6.4 speed fix (Hermes slow-fix playbook): the fallback walk is
  // SERIAL — nine keyed lanes x up to 30 s + Pollinations + BlockRun's
  // seven models x 2 attempts could stretch ONE user message past
  // 12 minutes before an honest error. Cap the whole walk at 120 s
  // for the chat path (opts.budgetMs overrides; inline passes 20 s).
  // A lane already in flight may overrun by one timeout, so the true
  // worst case is ~2.5 min, not 12. Per-lane cap stays 30 s (pinned).
  const startedAt = Date.now();
  const budgetMs = typeof opts.budgetMs === 'number' && opts.budgetMs > 0 ? opts.budgetMs : 120000;
  const remainingMs = () => budgetMs - (Date.now() - startedAt);
  const budgetSpentNote = 'بودجه‌ی زمانی مسیرهای جایگزین تمام شد — بقیه‌ی مسیرها امتحان نشدند';
  const lanesConfigured = aifallback.providers().length > 0;
  try {
    const fb = await aifallback.aiTextFallback(messages, { timeoutMs, budgetMs });
    if (fb.ok) return { ok: true, text: fb.text, lane: fb.provider, tried, lanesConfigured };
    if (fb.tried && fb.tried.length) fb.tried.forEach((e) => tried.push(e));
    else if (fb.missingKeys) tried.push('مسیر جایگزین تنظیم نشده (کلید نیست)');
    else if (fb.error) tried.push(fb.error);
  } catch (err) {
    tried.push(`مسیر جایگزین خطا داد: ${String(err.message || err).slice(0, 120)}`);
  }
  if (remainingMs() <= 0) {
    tried.push(budgetSpentNote);
    return { ok: false, tried, lanesConfigured };
  }
  try {
    const poll = await aiMod.pollinationsText(messages, { timeoutMs: Math.min(timeoutMs, 60000, remainingMs()) });
    if (poll.ok) return { ok: true, text: poll.text, lane: 'pollinations', tried, lanesConfigured };
    tried.push(`Pollinations: ${poll.error}`);
  } catch (err) {
    tried.push(`Pollinations: ${String(err.message || err).slice(0, 120)}`);
  }
  if (remainingMs() <= 0) {
    tried.push(budgetSpentNote);
    return { ok: false, tried, lanesConfigured };
  }
  // v6.4 BlockRun: keyless LAST lane, after Pollinations — no key, no
  // secret; free capacity is flaky, so a failure here just ends the
  // chain and the caller reports the whole tried list (BlockRun named).
  // At most 3 models in the chat path — the full free list (7 models
  // x 2 attempts x 30 s) is the slowest tail of the walk.
  try {
    const br = await aifallback.blockrunText(messages, { timeoutMs: Math.min(timeoutMs, remainingMs()), maxModels: 3 });
    if (br.ok) return { ok: true, text: br.text, lane: 'blockrun', tried, lanesConfigured };
    tried.push(`BlockRun: ${br.error}`);
  } catch (err) {
    tried.push(`BlockRun: ${String(err.message || err).slice(0, 120)}`);
  }
  return { ok: false, tried, lanesConfigured };
}

// Read an SSE stream, calling onText(delta) for each content chunk.
// onText is awaited, so edits happen in order.
async function readSse(stream, onText) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const handleLine = async (line) => {
    const t = line.trim();
    if (!t.startsWith('data:')) return false;
    const payload = t.slice(5).trim();
    if (payload === '[DONE]') return true;
    try {
      const json = JSON.parse(payload);
      const delta =
        json.choices?.[0]?.delta?.content ||
        json.choices?.[0]?.message?.content ||
        '';
      if (delta) await onText(delta);
    } catch {
      // ignore a malformed chunk
    }
    return false;
  };
  while (true) {
    const { done, value } = await reader.read();
    if (value) buf += decoder.decode(value, { stream: true });
    if (done) {
      buf += decoder.decode();
      if (buf.trim()) await handleLine(buf);
      break;
    }
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (await handleLine(line)) return;
    }
  }
}


// ---------------------------------------------------------------------------
// File handling: receive / analyse / do / send back.
// Hard limit (Telegram's, not ours): a bot can download files up to
// 20 MB only. Over that, a plain Persian message — never silence.
// Files are downloaded to /tmp only, never stored in the repo or the
// memory file. The downloaded working file is kept until a new file
// arrives or /new — generated outputs are deleted right after sending.
// ---------------------------------------------------------------------------
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const TEXT_EXTS = new Set(['txt', 'md', 'json', 'csv', 'srt', 'vtt', 'ass', 'log', 'xml', 'yaml', 'yml', 'html', 'htm', 'css', 'js', 'mjs', 'ts', 'py', 'sh', 'bash', 'sql', 'ini', 'cfg', 'conf', 'tex', 'rst', 'tsv', 'ssa', 'properties']);
const OFFICE_EXTS = new Set(['docx', 'xlsx', 'pptx']);
// v6.1 (item 29): media sent as a Telegram *document* (kind 'document')
// must route by extension/mime too — users send .mp4/.mkv/.mp3 as files,
// and the old kind-only check rejected them as unreadable.
const VIDEO_EXTS = new Set(['mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v', '3gp', 'flv', 'wmv']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'wma', 'aiff']);
const ZIP_EXTS = new Set(['zip', 'epub', 'apk', 'jar']);
// Words that mean "this message is an instruction for the working file".
const FILE_TASK_KEYWORDS = ['زیرنویس', 'ترجمه', 'تصحیح', 'همگام', 'تبدیل', 'گیف', 'خلاصه', 'ایراد', 'فایل', 'عکس', 'ویدیو', 'ویدئو', 'صدا', 'متن', 'اینو', 'این را', 'این فایل', 'استخراج', 'باز کن', 'بیرون بکش'];
function looksLikeFileInstruction(text) {
  return FILE_TASK_KEYWORDS.some((k) => (text || '').includes(k));
}

const awaitingSync = new Map(); // userId -> file (waiting for a shift amount)

function fileInfoFromMessage(msg) {
  if (msg.document) {
    return { fileId: msg.document.file_id, name: msg.document.file_name || 'document', size: msg.document.file_size || 0, mime: msg.document.mime_type || '', kind: 'document' };
  }
  if (msg.photo) {
    const biggest = msg.photo[msg.photo.length - 1];
    return { fileId: biggest.file_id, name: 'photo.jpg', size: biggest.file_size || 0, mime: 'image/jpeg', kind: 'photo' };
  }
  if (msg.video) {
    return { fileId: msg.video.file_id, name: msg.video.file_name || 'video.mp4', size: msg.video.file_size || 0, mime: msg.video.mime_type || 'video/mp4', kind: 'video' };
  }
  if (msg.audio) {
    return { fileId: msg.audio.file_id, name: msg.audio.file_name || 'audio.mp3', size: msg.audio.file_size || 0, mime: msg.audio.mime_type || 'audio/mpeg', kind: 'audio' };
  }
  if (msg.voice) {
    return { fileId: msg.voice.file_id, name: 'voice.ogg', size: msg.voice.file_size || 0, mime: 'audio/ogg', kind: 'voice' };
  }
  return null;
}

function kindLabel(info) {
  return { photo: 'عکس', document: 'سند', video: 'ویدیو', audio: 'صوت', voice: 'ویس' }[info.kind] || 'فایل';
}

// .docx/.xlsx/.pptx are ZIPs: scan local file headers, inflate DEFLATE
// entries, pull text from the XML. Node built-ins only (zlib).
function extractOfficeText(buf) {
  const zlib = require('node:zlib');
  const texts = [];
  let off = 0;
  while (off + 30 <= buf.length) {
    if (buf.readUInt32LE(off) !== 0x04034b50) break;
    const method = buf.readUInt16LE(off + 8);
    const compSize = buf.readUInt32LE(off + 18);
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const name = buf.toString('utf8', off + 30, off + 30 + nameLen);
    const dataStart = off + 30 + nameLen + extraLen;
    const dataEnd = Math.min(dataStart + compSize, buf.length);
    if (/\.xml$/.test(name) && !name.includes('[Content_Types]')) {
      try {
        let xml = '';
        if (method === 8) xml = zlib.inflateRawSync(buf.subarray(dataStart, dataEnd)).toString('utf8');
        else if (method === 0) xml = buf.toString('utf8', dataStart, dataEnd);
        const runs = xml.match(/<(?:w:t|a:t|t)[^>]*>([^<]*)<\/(?:w:t|a:t|t)>/g) || [];
        for (const r of runs) {
          const inner = r.replace(/<[^>]*>/g, '');
          if (inner) texts.push(inner);
        }
        if (!runs.length) {
          const vals = xml.match(/<v>([^<]*)<\/v>/g) || [];
          for (const v of vals) texts.push(v.replace(/<[^>]*>/g, ''));
        }
      } catch { /* skip unreadable entry */ }
    }
    off = dataEnd;
  }
  return texts.join('\n');
}

// v6.1 (item 29): ZIP-family listing — walk local file headers (same
// pattern as extractOfficeText) and report entries with sizes.
// Returns [] when the buffer is not a readable ZIP.
function listZipEntries(buf) {
  const entries = [];
  let off = 0;
  while (off + 30 <= buf.length) {
    if (buf.readUInt32LE(off) !== 0x04034b50) break;
    const method = buf.readUInt16LE(off + 8);
    const compSize = buf.readUInt32LE(off + 18);
    const uncompSize = buf.readUInt32LE(off + 22);
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const name = buf.toString('utf8', off + 30, off + 30 + nameLen);
    const dataStart = off + 30 + nameLen + extraLen;
    const dataEnd = Math.min(dataStart + compSize, buf.length);
    if (name && !name.endsWith('/')) entries.push({ name, method, compSize, uncompSize, dataStart, dataEnd });
    if (dataEnd <= off) break;
    off = dataEnd;
  }
  return entries;
}
// Inflate one stored/deflated ZIP entry (DEFLATE = 8, stored = 0).
function extractZipEntry(buf, entry) {
  const zlib = require('node:zlib');
  const slice = buf.subarray(entry.dataStart, entry.dataEnd);
  if (entry.method === 8) return zlib.inflateRawSync(slice);
  if (entry.method === 0) return Buffer.from(slice);
  throw new Error(`روش فشرده‌سازی ${entry.method} پشتیبانی نمی‌شود`);
}
// v6.1 (item 29): TAR listing — 512-byte headers (name 0..100, size
// octal 124..136, typeflag 156: '0'/'' = file, '5' = dir).
function listTarEntries(buf) {
  const entries = [];
  let off = 0;
  while (off + 512 <= buf.length) {
    const header = buf.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.toString('utf8', 0, 100).replace(/\0.*$/s, '').trim();
    const sizeStr = header.toString('utf8', 124, 136).replace(/\0.*$/s, '').trim();
    const size = parseInt(sizeStr || '0', 8);
    if (!name) break;
    const typeflag = String.fromCharCode(header[156] || 48);
    if (typeflag !== '5') entries.push({ name, size: Number.isFinite(size) ? size : 0, dataStart: off + 512, dataEnd: off + 512 + (Number.isFinite(size) ? size : 0) });
    off += 512 + Math.ceil((Number.isFinite(size) ? size : 0) / 512) * 512;
  }
  return entries;
}

// SRT: deterministic parse / audit / fix — computed, never invented.
function parseSrt(text) {
  const blocks = [];
  const parts = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split(/\n\s*\n/);
  for (const part of parts) {
    const lines = part.split('\n').filter((l) => l.trim() !== '');
    if (lines.length < 2) continue;
    const idx = Number(lines[0]);
    const tm = lines[1] && lines[1].match(/(\d{2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})/);
    if (!tm) continue;
    blocks.push({ idx: Number.isFinite(idx) ? idx : null, start: tm[1], end: tm[2], text: lines.slice(2).join('\n') });
  }
  return blocks;
}
function srtTimeToMs(t) {
  const m = t.match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/);
  if (!m) return 0;
  return ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4]);
}
function srtMsToTime(ms) {
  const h = String(Math.floor(ms / 3600000)).padStart(2, '0');
  const m = String(Math.floor(ms / 60000) % 60).padStart(2, '0');
  const sec = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  const x = String(ms % 1000).padStart(3, '0');
  return `${h}:${m}:${sec},${x}`;
}
function auditSrt(text) {
  const blocks = parseSrt(text);
  const defects = [];
  let prevEnd = -1;
  let prevText = '';
  blocks.forEach((b, i) => {
    const n = i + 1;
    if (b.idx !== null && b.idx !== n) defects.push({ block: n, kind: 'شماره‌گذاری', detail: `شماره‌ی بلوک ${b.idx} است، باید ${n} باشد` });
    const start = srtTimeToMs(b.start);
    const end = srtTimeToMs(b.end);
    if (end <= start) defects.push({ block: n, kind: 'زمان', detail: 'زمان پایان قبل از شروع است' });
    else if (end - start > 7000) defects.push({ block: n, kind: 'زمان', detail: `طول نمایش ${((end - start) / 1000).toFixed(1)} ثانیه است (بیشتر از ۷ ثانیه)` });
    if (prevEnd >= 0 && start < prevEnd) defects.push({ block: n, kind: 'همپوشانی', detail: `شروع بلوک (${b.start}) قبل از پایان بلوک قبل است` });
    for (const line of b.text.split('\n')) {
      if (line.length > 42) defects.push({ block: n, kind: 'خط طولانی', detail: `خط ${line.length} حرف است (بیشتر از ۴۲)` });
    }
    const cps = b.text.replace(/\s/g, '').length / Math.max((end - start) / 1000, 0.1);
    if (cps > 20) defects.push({ block: n, kind: 'سرعت', detail: `سرعت خواندن ${cps.toFixed(0)} حرف در ثانیه است (بیشتر از ۲۰)` });
    if (/[A-Za-z]{4,}/.test(b.text) && (b.text.match(/[A-Za-z]/g) || []).length > b.text.length * 0.5) {
      defects.push({ block: n, kind: 'ترجمه‌نشده', detail: 'این بلوک بیشتر انگلیسی است' });
    }
    if (b.text === prevText && b.text) defects.push({ block: n, kind: 'تکراری', detail: 'متن بلوک قبل تکرار شده' });
    prevEnd = Math.max(prevEnd, end);
    prevText = b.text;
  });
  return { blocks, defects };
}
// v6: also drops exact duplicate blocks and splits over-long lines at
// word boundaries (max 42 chars, via subtitles.splitLongSrtLines).
// Returns { text, changedBlocks, removed, split } — changedBlocks counts
// blocks actually touched (dropped + text/timing changed), NOT renumber
// shifts, so the caption never claims more work than the fixer did.
function fixSrt(text) {
  const { blocks } = auditSrt(text);
  const fixed = [];
  let prevEnd = -1;
  let prevText = '';
  let changedBlocks = 0;
  let removed = 0;
  let split = 0;
  blocks.forEach((b) => {
    // Exact duplicate of the previous kept block: drop it. The v5 fixer
    // kept every duplicate — the user's 595-defect file was mostly these.
    if (b.text && b.text === prevText) { removed++; changedBlocks++; return; }
    let start = srtTimeToMs(b.start);
    let end = srtTimeToMs(b.end);
    let touched = false;
    if (end <= start) { end = start + 1000; touched = true; }
    if (start < prevEnd) { start = prevEnd + 40; touched = true; }
    if (end <= start) { end = start + 1000; touched = true; }
    let outText = b.text;
    const splitText = subtitles.splitLongSrtLines(b.text);
    if (splitText !== b.text) { outText = splitText; split++; touched = true; }
    if (touched) changedBlocks++;
    fixed.push(`${fixed.length + 1}\n${srtMsToTime(start)} --> ${srtMsToTime(end)}\n${outText}`);
    prevEnd = end;
    prevText = b.text;
  });
  return { text: fixed.join('\n\n') + '\n', changedBlocks, removed, split };
}
function srtToVtt(text) {
  const blocks = parseSrt(text);
  const out = ['WEBVTT', ''];
  for (const b of blocks) {
    out.push(`${b.idx ?? ''}`);
    out.push(`${b.start.replace(',', '.')} --> ${b.end.replace(',', '.')}`);
    out.push(b.text, '');
  }
  return out.join('\n');
}
function vttToSrt(text) {
  const body = text.replace(/^WEBVTT[^\n]*\n/, '');
  const blocks = parseSrt(body);
  return blocks.map((b, i) => `${i + 1}\n${b.start.replace('.', ',')} --> ${b.end.replace('.', ',')}\n${b.text}`).join('\n\n') + '\n';
}

function probeDurationSec(filePath) {
  try {
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', filePath], { encoding: 'utf8', timeout: 10000 });
    const n = parseFloat((r.stdout || '').trim());
    return Number.isFinite(n) ? n : 0;
  } catch { return 0; }
}

// Persian text PNG via Pillow/Raqm (same path as the existing Persian
// PNG work): Vazirmatn first, then Noto Naskh, then DejaVu.
function renderPersianPng(text, outPath) {
  if (!TOOLS.python3) return false;
  const font = findPersianFont();
  if (!font) return false;
  const script = `
from PIL import Image, ImageDraw, ImageFont
f = ImageFont.truetype(${JSON.stringify(font)}, 44)
im = Image.new('RGBA', (960, 120), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
d.text((950, 10), ${JSON.stringify(text)}, font=f, fill=(255, 255, 255, 255), direction='rtl', language='fa', stroke_width=2, stroke_fill=(0, 0, 0, 255))
im.save(${JSON.stringify(outPath)})
print('png ok')
`;
  const r = spawnSync('python3', ['-c', script], { encoding: 'utf8', timeout: 20000 });
  return r.status === 0 && fs.existsSync(outPath);
}

// GIF: photo -> 3s GIF, video -> trimmed to 10s max (said plainly).
// ffmpeg palettegen + paletteuse, light size, plays natively in Telegram.
async function makeGif(inputPath, text, isVideo, videoDurationSec) {
  if (!TOOLS.ffmpeg) throw new Error('ffmpeg نصب نیست؛ ساخت گیف ممکن نیست.');
  const base = path.join(os.tmpdir(), `mini-hermes-gif-${Date.now()}`);
  const gifPath = `${base}.gif`;
  const trimmed = isVideo && videoDurationSec > 10;
  const inputArgs = isVideo ? ['-ss', '0', '-t', '10', '-i', inputPath] : ['-loop', '1', '-t', '3', '-i', inputPath];
  let args = [...inputArgs, '-vf', 'fps=10,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse', '-y', gifPath];
  let textApplied = false;
  if (text) {
    const textPng = `${base}-text.png`;
    if (renderPersianPng(text, textPng)) {
      textApplied = true;
      args = [...inputArgs, '-i', textPng, '-filter_complex', '[0:v]fps=10,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse[g];[g][1:v]overlay=(W-w)/2:H-h-10[out]', '-map', '[out]', '-y', gifPath];
    }
  }
  await new Promise((resolve, reject) => {
    execFile('ffmpeg', args, { timeout: 60000 }, (err) => (err ? reject(err) : resolve()));
  });
  return { gifPath, trimmed, textApplied };
}

async function makeGifFlow(userId, chatId, file, text) {
  let statusMsg = null;
  try {
    await sendAction(chatId, 'upload_document');
    statusMsg = await sendHtml(chatId, { text: '✦ در حال پردازش...\nساخت گیف [>]' });
    const isVideo = file.kind === 'video';
    const duration = isVideo ? probeDurationSec(file.path) : 0;
    const { gifPath, trimmed, textApplied } = await makeGif(file.path, text, isVideo, duration);
    const gifName = file.name.replace(/\.[^.]+$/, '') + '.gif';
    await sendTelegramFile('sendAnimation', chatId, gifPath, gifName, trimmed ? UI_TEXT.gifTrimmed : undefined);
    const note = trimmed ? `\n${UI_TEXT.gifTrimmed}` : '';
    const textNote = text && !textApplied ? `\n${UI_TEXT.gifNoTextTool}` : '';
    await editHtml(chatId, statusMsg.message_id, `${UI_TEXT.done} گیف ساخته شد.${note}${textNote}`, nextStepsKeyboard('fileGeneric'));
    try { fs.unlinkSync(gifPath); } catch { /* ignore */ }
  } catch (err) {
    console.log('[mini-hermes] gif failed:', err.message);
    if (statusMsg) await editHtml(chatId, statusMsg.message_id, `ساخت گیف نشد: ${escapeHtml(err.message)}`, nextStepsKeyboard('fileGeneric'));
    else await sendHtml(chatId, { text: `ساخت گیف نشد: ${escapeHtml(err.message)}` });
  }
}

async function fixSrtFile(userId, chatId, file) {
  // v3 anti-fake: count the real diff (audit before/after) and verify
  // the output on disk BEFORE sending. The reply states what really
  // changed — counted by code, not by the model.
  // v6 honesty: a 0-change fix NEVER says "اصلاح شد". When the fixer
  // touches nothing, the bot says plainly that nothing changed and why,
  // and sends no file (it would be identical to the original).
  const receipt = work.createReceipt('srt-fix');
  receipt.markTool('srt-fix');
  try {
    const text = fs.readFileSync(file.path, 'utf8');
    const before = auditSrt(text);
    const result = fixSrt(text);
    const fixed = result.text;
    const after = auditSrt(fixed);
    if (result.changedBlocks === 0) {
      const caption = subtitles.buildSrtFixCaption({ blocks: before.blocks.length, beforeDefects: before.defects, afterDefects: after.defects, changedBlocks: 0 });
      await sendHtml(chatId, { text: caption.text });
      return;
    }
    const outPath = file.path.replace(/\.[^.]+$/, '') + '-fixed.srt';
    fs.writeFileSync(outPath, fixed);
    const verified = await work.verifyFile(outPath);
    receipt.finish(outPath);
    const caption = subtitles.buildSrtFixCaption({ blocks: before.blocks.length, beforeDefects: before.defects, afterDefects: after.defects, changedBlocks: result.changedBlocks, verified });
    await sendAction(chatId, 'upload_document');
    await sendTelegramFile('sendDocument', chatId, outPath, path.basename(outPath), caption.text);
    try { fs.unlinkSync(outPath); } catch { /* ignore */ }
  } catch (err) {
    await sendHtml(chatId, { text: `تصحیح نشد: ${escapeHtml(err.message)}` });
  }
}

async function syncSrtFile(userId, chatId, file) {
  awaitingSync.set(userId, file);
  await sendHtml(chatId, { text: 'همگام‌سازی: مقدار جابه‌جایی را به ثانیه بفرست؛ مثلاً «+2» یا «-1.5».' });
}

async function applySrtShift(userId, chatId, file, shiftSec) {
  const receipt = work.createReceipt('srt-shift');
  receipt.markTool('srt-shift');
  const text = fs.readFileSync(file.path, 'utf8');
  const blocks = parseSrt(text);
  const out = blocks.map((b, i) => {
    const start = Math.max(0, srtTimeToMs(b.start) + shiftSec * 1000);
    const end = Math.max(start + 100, srtTimeToMs(b.end) + shiftSec * 1000);
    return `${i + 1}\n${srtMsToTime(start)} --> ${srtMsToTime(end)}\n${b.text}`;
  }).join('\n\n') + '\n';
  const outPath = file.path.replace(/\.[^.]+$/, '') + '-synced.srt';
  fs.writeFileSync(outPath, out);
  const verified = await work.verifyFile(outPath);
  receipt.finish(outPath);
  await sendAction(chatId, 'upload_document');
  await sendTelegramFile('sendDocument', chatId, outPath, path.basename(outPath), `زیرنویس همگام‌شده (${shiftSec > 0 ? '+' : ''}${shiftSec} ثانیه) — ${blocks.length} بلوک، ${verified.lines} خط`);
  try { fs.unlinkSync(outPath); } catch { /* ignore */ }
}

// Conversions the bot can really do. Returns true when it handled the
// instruction; false when no conversion matched (caller falls through
// to analysis). A missing tool is said plainly, never faked.
async function convertFile(userId, chatId, file, instruction) {
  const name = file.name.toLowerCase();
  const ext = (name.split('.').pop() || '');
  if (ext === 'srt' && /vtt/.test(instruction)) {
    const out = file.path.replace(/\.[^.]+$/, '') + '.vtt';
    fs.writeFileSync(out, srtToVtt(fs.readFileSync(file.path, 'utf8')));
    const v = await work.verifyFile(out);
    await sendAction(chatId, 'upload_document');
    await sendTelegramFile('sendDocument', chatId, out, path.basename(out), `تبدیل شد: srt به vtt — ${v.lines} خط`);
    try { fs.unlinkSync(out); } catch { /* ignore */ }
    return true;
  }
  if (ext === 'vtt' && /srt/.test(instruction)) {
    const out = file.path.replace(/\.[^.]+$/, '') + '.srt';
    fs.writeFileSync(out, vttToSrt(fs.readFileSync(file.path, 'utf8')));
    const v = await work.verifyFile(out);
    await sendAction(chatId, 'upload_document');
    await sendTelegramFile('sendDocument', chatId, out, path.basename(out), `تبدیل شد: vtt به srt — ${v.lines} خط`);
    try { fs.unlinkSync(out); } catch { /* ignore */ }
    return true;
  }
  if (/گیف/.test(instruction) && (file.kind === 'photo' || (file.mime || '').startsWith('image/') || file.kind === 'video' || (file.mime || '').startsWith('video/') || VIDEO_EXTS.has(ext))) {
    await makeGifFlow(userId, chatId, file, instruction.replace(/گیف/g, '').trim());
    return true;
  }
  // Extract the audio track — ONLY on an explicit extraction ask.
  // (Was a bare /صدا|صوت/ match: it hijacked every audio instruction
  // containing the word «صدا», e.g. «تغییر صدا ۲» never reached pitch.)
  if ((/صدا( را| رو)? جدا|صداش(و| را) جدا|استخراج صدا/.test(instruction)) && (file.kind === 'video' || file.kind === 'audio' || (file.mime || '').startsWith('video/') || (file.mime || '').startsWith('audio/') || VIDEO_EXTS.has(ext) || AUDIO_EXTS.has(ext))) {
    if (!TOOLS.ffmpeg) {
      await sendHtml(chatId, { text: 'ffmpeg نصب نیست؛ جدا کردن صدا ممکن نیست.' });
      return true;
    }
    const out = file.path.replace(/\.[^.]+$/, '') + '.mp3';
    await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-v', 'error', '-i', file.path, '-vn', '-c:a', 'libmp3lame', out], { timeout: 60000 }, (e) => (e ? reject(e) : resolve())));
    const info = await audio.audioInfo(out);
    await sendAction(chatId, 'upload_voice');
    await sendTelegramFile('sendAudio', chatId, out, path.basename(out), info.ok ? `صدا جدا شد — ${Math.round(info.duration_sec)} ثانیه` : undefined);
    try { fs.unlinkSync(out); } catch { /* ignore */ }
    return true;
  }
  if ((/کوچیک|کوچک|resize/.test(instruction)) && file.kind === 'photo') {
    if (!TOOLS.ffmpeg) {
      await sendHtml(chatId, { text: 'ffmpeg نصب نیست؛ تغییر اندازه ممکن نیست.' });
      return true;
    }
    const out = file.path.replace(/\.[^.]+$/, '') + '-small.jpg';
    await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-v', 'error', '-i', file.path, '-vf', 'scale=800:-1', out], { timeout: 30000 }, (e) => (e ? reject(e) : resolve())));
    await work.verifyFile(out);
    await sendAction(chatId, 'upload_photo');
    await sendTelegramFile('sendPhoto', chatId, out, path.basename(out), 'عکس کوچک شد: عرض ۸۰۰ پیکسل');
    try { fs.unlinkSync(out); } catch { /* ignore */ }
    return true;
  }
  return false;
}

// Shared streaming answer: status message (Xscape phases) -> throttled
// plain edits -> final formatted edit + quick-action buttons.
// Returns the final answer text ('' on failure/cancel).
// v5 anti-fake: tools that really ran during the current AI turn,
// per user. Marked by the real tool steps that can precede an AI
// answer in the same turn (file download in handleFileMessage,
// ffmpeg frame extraction in aiAnalyseVideo). takeTurnTools drains
// the list, so a tool never leaks into the next turn. The free-text
// path runs NO tools at all, so its list is empty by construction —
// exactly the case the flag must catch.
const turnTools = new Map(); // userId -> string[]
function markTurnTool(userId, name) {
  if (!name) return;
  const list = turnTools.get(userId) || [];
  if (!list.includes(name)) list.push(name);
  turnTools.set(userId, list);
}
function takeTurnTools(userId) {
  const list = turnTools.get(userId) || [];
  turnTools.delete(userId);
  return list;
}

// Last user text of a messages array (string content, or text parts
// of a multimodal content array). Used for the anti-fake question:
// did the user actually ask for a file/task action?
function lastUserTextOf(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m || m.role !== 'user') continue;
    if (typeof m.content === 'string') return m.content;
    if (Array.isArray(m.content)) {
      return m.content.filter((p) => p && p.type === 'text').map((p) => p.text || '').join('\n');
    }
    return '';
  }
  return '';
}

async function aiStreamAnswer(chatId, userId, messages, model, opts = {}) {
  const aiTaskId = `a${Date.now()}-${++taskCounter}`;
  const aborter = new AbortController();
  const aiTask = { id: aiTaskId, chatId, userId, cancelled: false, messageId: null, abort: () => aborter.abort() };
  aiTasks.set(userId, aiTask);
  await sendAction(chatId, 'typing');
  const typingTimer = setInterval(() => { if (!aiTask.cancelled) sendAction(chatId, 'typing'); }, 4000);
  let sent;
  let messageId;
  // v3 edit-in-place: a quick action edits the ANSWER message itself
  // instead of sending a new one. Otherwise a fresh status message.
  if (opts.editMessageId) {
    messageId = opts.editMessageId;
    try {
      await tg('editMessageText', { chat_id: chatId, message_id: messageId, text: UI_TEXT.phaseStatus(UI_TEXT.phases, 0, 0), reply_markup: stopKeyboard(aiTaskId) });
    } catch (err) {
      console.log('[mini-hermes] editMessageText failed:', err.message);
      clearInterval(typingTimer);
      aiTasks.delete(userId);
      return '';
    }
  } else {
    try {
      sent = await tg('sendMessage', {
        chat_id: chatId,
        text: UI_TEXT.phaseStatus(UI_TEXT.phases, 0, 0),
        reply_markup: stopKeyboard(aiTaskId),
        ...(opts.replyTo ? { reply_to_message_id: opts.replyTo } : {}),
      });
    } catch (err) {
      clearInterval(typingTimer);
      aiTasks.delete(userId);
      console.log('[mini-hermes] sendMessage failed:', err.message);
      return '';
    }
    messageId = sent.message_id;
  }
  aiTask.messageId = messageId;
  const startedAt = Date.now();
  const elapsed = () => Math.floor((Date.now() - startedAt) / 1000);
  let phaseIdx = 0;
  let firstChunk = false;
  const phaseTimer = setInterval(() => {
    if (firstChunk || aiTask.cancelled) return;
    tg('editMessageText', { chat_id: chatId, message_id: messageId, text: UI_TEXT.phaseStatus(UI_TEXT.phases, phaseIdx, elapsed()), reply_markup: stopKeyboard(aiTaskId) }).catch(() => {});
  }, 1000);
  const editPlain = async (text) => {
    try { await tg('editMessageText', { chat_id: chatId, message_id: messageId, text }); } catch (err) { console.log('[mini-hermes] editMessageText failed:', err.message); }
  };
  let answer = '';
  // v5 anti-fake: which real tools ran in this turn (explicit opt
  // wins; otherwise drain the per-turn tracker). Declared BEFORE the
  // try so the v6.4 fallback path in the catch can apply the same
  // anti-fake flag to a fallback answer.
  const toolsUsed = Array.isArray(opts.toolsUsed) ? opts.toolsUsed : takeTurnTools(userId);
  try {
    // Batch K port: surface the retry-backoff line in the status
    // message while the call retries, and record the winning model's
    // latency for the smart pick.
    let lastRetryShown = 0;
    const { stream, isJson, model: usedModel, ms: firstByteMs } = await geminiStreamBody(messages, aborter.signal, model, {
      onRetry: (attempt, total) => {
        if (attempt === lastRetryShown || aiTask.cancelled) return;
        lastRetryShown = attempt;
        const retryText = `${UI_TEXT.phaseStatus(UI_TEXT.phases, phaseIdx, elapsed())}\n${presentation.retryLine(attempt, total)}`;
        tg('editMessageText', { chat_id: chatId, message_id: messageId, text: retryText, reply_markup: stopKeyboard(aiTaskId) }).catch(() => {});
      },
    });
    if (usedModel && firstByteMs) recordModelLatency(usedModel, firstByteMs);
    phaseIdx = 1;
    if (isJson) {
      const raw = await new Response(stream).text();
      const json = JSON.parse(raw);
      answer = json.choices?.[0]?.message?.content || '';
      firstChunk = true;
      clearInterval(phaseTimer);
    } else {
      let lastSent = '';
      let editing = false;
      const maybeEdit = async () => {
        if (editing || !answer.trim() || answer === lastSent) return;
        editing = true;
        lastSent = answer;
        await editPlain(answer);
        editing = false;
      };
      const timer = setInterval(() => { maybeEdit(); }, 1000);
      try {
        await readSse(stream, (delta) => {
          if (!firstChunk) { firstChunk = true; clearInterval(phaseTimer); phaseIdx = 2; }
          answer += delta;
        });
      } finally { clearInterval(timer); }
      if (answer.trim()) await maybeEdit();
    }
    if (aiTask.cancelled) { await editPlain(UI_TEXT.cancelled); return ''; }
    if (!answer.trim()) { await editPlain(UI_TEXT.aiEmpty); return ''; }
    // Final edit: v5 anti-fake flag first — appends one honest line
    // when the answer claims a file/action is done but no tool ran
    // in this turn and the user asked for a file/task action — then
    // full HTML formatting + contextual buttons. The flagged text
    // is also what is returned/stored, so history stays honest.
    const flaggedAnswer = work.flagUnverifiedClaims(answer, toolsUsed, work.askedForFileAction(lastUserTextOf(messages)));
    // v6.1: proposal detection — an AI answer that promises a build
    // after approval becomes a REAL proposal (a registered pending
    // action + the تایید/لغو pair ONLY on this message). Otherwise
    // the buttons come from the answer content (buttons.js policy).
    // The give-up guard (task A): a bare "I don't understand" while
    // a context is active becomes a SPECIFIC question naming it.
    const userText = lastUserTextOf(messages);
    let outText = flaggedAnswer;
    let keyboard;
    if (!opts.noQuickActions) {
      const proposal = buttons.detectProposal(flaggedAnswer, userText);
      if (proposal) {
        const pid = registerPendingAction({
          kind: proposal.kind, userId, chatId, messageId, expire: 'strip',
          prompt: proposal.prompt, genre: proposal.genre, title: proposal.title,
        });
        keyboard = contextualKeyboard({ proposalId: pid });
      } else {
        keyboard = contextualKeyboard({ text: flaggedAnswer, userText });
      }
    }
    if (movies.isGiveUpAnswer(outText)) {
      const specific = specificQuestionFor(userId, chatId, userText);
      if (specific) outText = specific;
    }
    const finalText = formatFinalAnswer(outText);
    try {
      await tg('editMessageText', { chat_id: chatId, message_id: messageId, text: finalText, parse_mode: 'HTML', ...(keyboard ? { reply_markup: keyboard } : {}) });
    } catch (err) {
      await editPlain(stripHtmlTags(outText));
    }
    return outText;
  } catch (err) {
    clearInterval(phaseTimer);
    if (aiTask.cancelled || err.name === 'AbortError') {
      await editHtml(chatId, messageId, UI_TEXT.cancelled, { inline_keyboard: [[btn(UI_TEXT.buttons.restart, 'retry:ai')]] });
      return '';
    }
    console.log('[mini-hermes] AI failed:', err.message);
    // v6.4: Gemini exhausted — try the non-Gemini lanes BEFORE telling
    // the user the quota is gone. A real fallback answer is delivered
    // as the answer (same anti-fake flag, proposal detection, give-up
    // guard, formatting and buttons as a normal reply) and returned
    // so the caller records the turn in history like a normal answer.
    // v6.4 failover-speed: the chat path caps a hanging lane at 30 s
    // (the lanes' own minTimeoutMs floors — a healthy lane answers
    // in <12 s in the codespace probe, 14–25 s from the VM, so 30 s
    // never cuts off a healthy lane; the old 45 s let one hanging
    // lane eat nearly a minute before the next lane was tried).
    const fb = await tryFallbackLanes(messages, { timeoutMs: 30000 });
    if (fb.ok) {
      console.log('[mini-hermes] AI answered via fallback lane:', fb.lane);
      const fbUserText = lastUserTextOf(messages);
      const fbFlagged = work.flagUnverifiedClaims(fb.text, toolsUsed, work.askedForFileAction(fbUserText));
      let fbOut = fbFlagged;
      let fbKeyboard;
      if (!opts.noQuickActions) {
        const fbProposal = buttons.detectProposal(fbFlagged, fbUserText);
        if (fbProposal) {
          const pid = registerPendingAction({
            kind: fbProposal.kind, userId, chatId, messageId, expire: 'strip',
            prompt: fbProposal.prompt, genre: fbProposal.genre, title: fbProposal.title,
          });
          fbKeyboard = contextualKeyboard({ proposalId: pid });
        } else {
          fbKeyboard = contextualKeyboard({ text: fbFlagged, userText: fbUserText });
        }
      }
      if (movies.isGiveUpAnswer(fbOut)) {
        const specific = specificQuestionFor(userId, chatId, fbUserText);
        if (specific) fbOut = specific;
      }
      const fbFinal = formatFinalAnswer(fbOut);
      try {
        await tg('editMessageText', { chat_id: chatId, message_id: messageId, text: fbFinal, parse_mode: 'HTML', ...(fbKeyboard ? { reply_markup: fbKeyboard } : {}) });
      } catch (editErr) {
        await editPlain(stripHtmlTags(fbOut));
      }
      return fbOut;
    }
    // v5: an exhausted AI call means the probed primary may have gone
    // stale (overload moves during the day) — re-probe in the background,
    // at most once per 30 minutes (5 when NO model is live at all, so
    // recovery is fast), so the next call uses a live model.
    const reprobeThrottleMs = MODEL_PROBE.primary ? 30 * 60 * 1000 : 5 * 60 * 1000;
    if (!MODEL_PROBE.lastReprobeAt || Date.now() - MODEL_PROBE.lastReprobeAt > reprobeThrottleMs) {
      MODEL_PROBE.lastReprobeAt = Date.now();
      probeModels().catch((e) => console.log('[mini-hermes] re-probe failed:', e.message));
    }
    const m = err.message || '';
    // v4: every AI failure names its exact cause in plain Persian
    // (heal.classifyError is the single source of truth for the kind).
    // The bare generic ERROR_LINE is only a last resort, and even then
    // it carries the underlying reason with it.
    const kind = heal.classifyError(err).kind;
    // v5: diagnose the exhausted failure for real (every model x key
    // lane already tried, plus the v6.4 fallback lanes) and record it
    // — /status shows the summary.
    heal.recordDiagnosis(
      [{ step: 'تماس با هوش مصنوعی (همهٔ مدل‌ها و کلیدها + مسیرهای جایگزین)', ok: false, detail: ((err.message || kind) + (fb.tried.length ? ' | جایگزین: ' + fb.tried.join('؛ ') : '')).slice(0, 200) }],
      kind === 'ai-auth'
        ? 'یک کلید تازهٔ هوش مصنوعی لازم است.'
        : kind === 'ai-429'
          ? 'چند دقیقه صبر کن و پیامت را دوباره بفرست.'
          : 'پیامت را دوباره بفرست؛ اگر باز هم نشد، بگو چه کار می‌خواستی بکنی.',
    );
    // v6.4: the quota/server-error text names what the fallback tried,
    // and picks the no-fallback wording when no fallback lane was even
    // configured — never pretend TokenRouter was tried when it was not.
    const triedNote = fb.tried.length ? `\nامتحان‌شده: ${fb.tried.join('؛ ')}` : '';
    const text = m.includes('429') || kind === 'ai-429'
      ? (fb.lanesConfigured ? UI_TEXT.quotaExhausted : UI_TEXT.quotaExhaustedNoFallback) + triedNote
      : (m.includes('401') || m.includes('403')) || kind === 'ai-auth' ? UI_TEXT.keysInvalid
      : m.includes('GEMINI_API_KEY is not set') ? UI_TEXT.keysMissing
      : kind === 'ai-500' ? UI_TEXT.aiServerError(m.replace(/^(Gemini|Kiwi) HTTP /, 'HTTP ')) + triedNote
      : kind === 'timeout' || kind === 'network' ? UI_TEXT.aiNetworkError
      : `${ERROR_LINE}\nعلت: ${escapeHtml(m.slice(0, 200))}`;
    await editHtml(chatId, messageId, text, nav.ensureBackAndClose({ inline_keyboard: [[btn(UI_TEXT.buttons.retry, 'retry:ai')], [btn(UI_TEXT.buttons.cancel, 'dismiss')]] }));
    return '';
  } finally {
    clearInterval(phaseTimer);
    clearInterval(typingTimer);
    if (aiTasks.get(userId) === aiTask) aiTasks.delete(userId);
  }
}

async function aiAnalyseText(userId, chatId, file, text, instruction) {
  const system = SYSTEM_PROMPT + '\n' + liveFactsText();
  const answer = await aiStreamAnswer(chatId, userId, [
    { role: 'system', content: system },
    { role: 'user', content: `${instruction}\n\nمتن فایل (${file.name}):\n${text}` },
  ], userModel(userId));
  if (answer) pushTurn(chatId, userId, `${instruction} [فایل: ${file.name}]`, answer);
}

async function aiAnalyseImage(userId, chatId, file, instruction) {
  let buf = fs.readFileSync(file.path);
  // Downscale large images before base64 (keeps the call small).
  if (buf.length > 2 * 1024 * 1024 && TOOLS.ffmpeg) {
    const small = file.path + '-small.jpg';
    try {
      await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-v', 'error', '-i', file.path, '-vf', 'scale=1280:-1', small], { timeout: 30000 }, (e) => (e ? reject(e) : resolve())));
      buf = fs.readFileSync(small);
      try { fs.unlinkSync(small); } catch { /* ignore */ }
    } catch { /* keep original */ }
  }
  const b64 = buf.toString('base64');
  const system = SYSTEM_PROMPT + '\n' + liveFactsText();
  const answer = await aiStreamAnswer(chatId, userId, [
    { role: 'system', content: system },
    { role: 'user', content: [{ type: 'text', text: instruction }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } }] },
  ], userModel(userId));
  if (answer) pushTurn(chatId, userId, `${instruction} [عکس: ${file.name}]`, answer);
}

async function aiAnalyseAudio(userId, chatId, file, instruction) {
  await sendAction(chatId, 'record_voice');
  const buf = fs.readFileSync(file.path);
  const format = (file.name.split('.').pop() || 'ogg').toLowerCase();
  const b64 = buf.toString('base64');
  const system = SYSTEM_PROMPT + '\n' + liveFactsText();
  const answer = await aiStreamAnswer(chatId, userId, [
    { role: 'system', content: system },
    { role: 'user', content: [{ type: 'text', text: instruction }, { type: 'input_audio', input_audio: { data: b64, format: ['mp3', 'wav', 'ogg'].includes(format) ? format : 'ogg' } }] },
  ], userModel(userId));
  if (answer) pushTurn(chatId, userId, `${instruction} [صدا: ${file.name}]`, answer);
  // v6.1 (item 30): return the transcription — makeSubtitlesFromVideo
  // builds the SRT from it. Without this return it was always
  // undefined, so subtitle creation ALWAYS reported failure even when
  // the transcription had worked (a false failure, the mirror of a
  // fake success).
  return answer || '';
}

async function aiAnalyseVideo(userId, chatId, file, instruction) {
  if (!TOOLS.ffmpeg) {
    await sendHtml(chatId, { text: 'ffmpeg نصب نیست؛ ویدیو را نمی‌توانم تحلیل کنم.' });
    return;
  }
  await sendAction(chatId, 'record_video');
  const duration = probeDurationSec(file.path) || 0;
  const frames = [];
  const stamps = duration > 0 ? [duration * 0.1, duration * 0.5, duration * 0.9] : [0, 1, 2];
  for (let i = 0; i < 3; i++) {
    const framePath = `${file.path}-frame${i}.jpg`;
    try {
      await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-v', 'error', '-ss', String(stamps[i]), '-i', file.path, '-frames:v', '1', '-vf', 'scale=640:-1', framePath], { timeout: 30000 }, (e) => (e ? reject(e) : resolve())));
      frames.push(framePath);
    } catch { /* skip frame */ }
  }
  if (frames.length) markTurnTool(userId, 'ffmpeg'); // v5 anti-fake: real ffmpeg ran in this turn
  const parts = [{ type: 'text', text: instruction }];
  for (const fp of frames) {
    parts.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${fs.readFileSync(fp).toString('base64')}` } });
  }
  const audioPath = `${file.path}-audio.mp3`;
  try {
    await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-v', 'error', '-i', file.path, '-vn', '-c:a', 'libmp3lame', audioPath], { timeout: 60000 }, (e) => (e ? reject(e) : resolve())));
    parts.push({ type: 'input_audio', input_audio: { data: fs.readFileSync(audioPath).toString('base64'), format: 'mp3' } });
  } catch { /* no audio track */ }
  const system = SYSTEM_PROMPT + '\n' + liveFactsText();
  const answer = await aiStreamAnswer(chatId, userId, [
    { role: 'system', content: system },
    { role: 'user', content: parts },
  ], userModel(userId));
  for (const fp of [...frames, audioPath]) { try { fs.unlinkSync(fp); } catch { /* ignore */ } }
  if (answer) pushTurn(chatId, userId, `${instruction} [ویدیو: ${file.name}]`, answer);
}

function faDigitsToEn(s) {
  return String(s || '').replace(/[۰-۹]/g, (d) => FA_DIGITS[d]);
}

// Subtitle creation from a video: extract audio, transcribe with the
// model, build an SRT with even timing. The timing is APPROXIMATE and
// the caption says so — Whisper is not installed, so word-exact
// timing does not exist here.
async function makeSubtitlesFromVideo(userId, chatId, file) {
  if (!TOOLS.ffmpeg) {
    await sendHtml(chatId, { text: 'ffmpeg نصب نیست؛ زیرنویس ساخته نمی‌شود.' });
    return;
  }
  const audioPath = `${file.path}-sub-audio.mp3`;
  try {
    await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-v', 'error', '-i', file.path, '-vn', '-c:a', 'libmp3lame', audioPath], { timeout: 120000 }, (e) => (e ? reject(e) : resolve())));
  } catch (e) {
    await sendHtml(chatId, { text: `صدای ویدیو جدا نشد: ${escapeHtml(e.message)}` });
    return;
  }
  const duration = probeDurationSec(file.path) || 0;
  const audioFile = { ...file, path: audioPath, name: 'audio.mp3', kind: 'audio' };
  const text = await aiAnalyseAudio(userId, chatId, audioFile, 'این صدا را کامل و دقیق به فارسی پیاده کن؛ هر جمله را در یک خط جدا بنویس، بدون هیچ توضیح اضافه.');
  try { fs.unlinkSync(audioPath); } catch { /* ignore */ }
  if (!text || !text.trim()) {
    await sendHtml(chatId, { text: 'پیاده‌سازی صدا انجام نشد.' });
    return;
  }
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) {
    await sendHtml(chatId, { text: 'متن قابل پیاده‌سازی پیدا نشد.' });
    return;
  }
  const total = duration > 0 ? duration : lines.length * 3;
  const per = total / lines.length;
  const blocks = lines.map((ln, i) => `${i + 1}\n${srtMsToTime(Math.round(i * per * 1000))} --> ${srtMsToTime(Math.round((i + 1) * per * 1000))}\n${ln}`);
  const outPath = file.path.replace(/\.[^.]+$/, '') + '.srt';
  fs.writeFileSync(outPath, blocks.join('\n\n') + '\n');
  const v = await work.verifyFile(outPath);
  await sendTelegramFile('sendDocument', chatId, outPath, path.basename(outPath),
    `زیرنویس ساخته شد: ${lines.length} خط — زمان‌بندی تقریبی است (متن از پیاده‌سازی صدا آمده، زمان هر خط به‌صورت مساوی تقسیم شده). ${v.lines} خط، ${v.bytes} بایت.`);
  try { fs.unlinkSync(outPath); } catch { /* ignore */ }
}

async function analyseFile(userId, chatId, file, instruction) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  // Conversions first: if the instruction asks for one, do it.
  if (instruction && (await convertFile(userId, chatId, file, instruction))) return;
  // SRT: deterministic defect audit (real, computed — never invented).
  if (ext === 'srt') {
    const text = fs.readFileSync(file.path, 'utf8');
    const { blocks, defects } = auditSrt(text);
    if (/تصحیح/.test(instruction || '')) { await fixSrtFile(userId, chatId, file); return; }
    if (/ایراد|مشکل|اشکال/.test(instruction || '')) {
      const lines = [`<b>✎ ایرادهای زیرنویس:</b> <code>${blocks.length}</code> بلوک، <code>${defects.length}</code> ایراد`];
      for (const d of defects.slice(0, 10)) lines.push(`بلوک ${d.block} — ${d.kind}: ${escapeHtml(d.detail)}`);
      if (defects.length > 10) lines.push(`و ${defects.length - 10} ایراد دیگر…`);
      if (!defects.length) lines.push('ایرادی پیدا نشد.');
      await sendHtml(chatId, { text: lines.join('\n'), reply_markup: nextStepsKeyboard('fileSrt') });
      return;
    }
    const lines = [`<b>✎ زیرنویس خوانده شد:</b> <code>${blocks.length}</code> بلوک`];
    lines.push(defects.length ? `${defects.length} ایراد پیدا شد؛ برای فهرست کامل «ایراداشو بگیر» را بفرست.` : 'ایرادی پیدا نشد.');
    await sendHtml(chatId, { text: lines.join('\n'), reply_markup: nextStepsKeyboard('fileSrt') });
    return;
  }
  // CSV files: real stats / top values / chart via chartstool.py
  // (stats is pure Python; chart needs matplotlib).
  if (ext === 'csv') {
    const ins = instruction || '';
    const cmd = /نمودار|چارت/.test(ins) ? 'chart' : /پرتکرار|بیشترین/.test(ins) ? 'top' : 'stats';
    const col = (ins.match(/ستون\s+(\S+)/) || [])[1] || '';
    let outPath = '';
    if (cmd === 'chart') outPath = file.path.replace(/\.csv$/i, '') + '-chart.png';
    const r = await new Promise((resolve) => {
      execFile('python3', [path.join(__dirname, 'chartstool.py'), cmd, file.path, ...(col ? ['--col', col] : []), ...(cmd === 'chart' ? ['--out', outPath] : [])],
        { timeout: 60000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => resolve({ err, stdout, stderr }));
    });
    let j = null;
    try { j = JSON.parse(r.stdout || ''); } catch { /* not JSON */ }
    if (r.err || !j || j.ok === false) {
      await sendHtml(chatId, { text: `آمار CSV نشد: ${escapeHtml((j && j.error) || (r.stderr || '').trim().slice(0, 200) || 'خطا')}` });
      return;
    }
    if (cmd === 'chart') {
      const v = await work.verifyFile(outPath);
      await sendTelegramFile('sendPhoto', chatId, outPath, path.basename(outPath), `نمودار ساخته شد: ${j.points} نقطه — ${v.bytes} بایت`);
      try { fs.unlinkSync(outPath); } catch { /* ignore */ }
      return;
    }
    if (cmd === 'top') {
      const lines = (j.top || []).map((t) => `• ${escapeHtml(String(t.value))} — ${t.count} بار`);
      await sendHtml(chatId, { text: `پرتکرارترین‌های ستون «${escapeHtml(j.col)}»:\n${lines.join('\n') || 'چیزی نیست.'}` });
      return;
    }
    if (!j.numeric) {
      await sendHtml(chatId, { text: `آمار CSV (${escapeHtml(file.name)}): ${j.rows} ردیف — ستون «${escapeHtml(j.col)}» عدد ندارد؛ ستون را بگو («آمار ستون score»).` });
      return;
    }
    await sendHtml(chatId, { text: `آمار CSV (${escapeHtml(file.name)}): ${j.rows} ردیف، ستون «${escapeHtml(j.col)}» — ${j.numeric} عدد، میانگین ${j.mean}، میانه ${j.median}، کمترین ${j.min}، بیشترین ${j.max}.` });
    return;
  }
  // Plain text files: read directly and summarise with the AI.
  if (TEXT_EXTS.has(ext)) {
    const text = fs.readFileSync(file.path, 'utf8').slice(0, 100000);
    await aiAnalyseText(userId, chatId, file, text, instruction || 'این متن را خلاصه کن و نکته‌های اصلی‌اش را بگو.');
    return;
  }
  // Office files: real doc tools first (search / edit / convert),
  // then text extraction + summary. Full cycle: find -> edit -> verify.
  if (OFFICE_EXTS.has(ext)) {
    const ins = instruction || '';
    if (/جست‌وجو|پیدا کن|بگرد/.test(ins)) {
      const q = ins.replace(/.*(جست‌وجو|پیدا کن|بگرد)\s*/, '').trim();
      const r = await docs.docSearch(file.path, q || '');
      if (!r.ok) { await sendHtml(chatId, { text: `جست‌وجو نشد: ${escapeHtml(r.error || '')}` }); return; }
      const lines = [`<b>❏ جست‌وجو در ${escapeHtml(file.name)}:</b> «${escapeHtml(q)}» — <code>${r.matches}</code> مورد`];
      for (const h of (r.hits || []).slice(0, 5)) lines.push(`• ${escapeHtml(h.where)}: ${escapeHtml(h.text)}`);
      await sendHtml(chatId, { text: lines.join('\n') });
      return;
    }
    if (/اضافه کن|ویرایش|عوض کن|بنویس/.test(ins) && !/خلاصه/.test(ins)) {
      const textToAdd = ins.replace(/.*(اضافه کن|ویرایش|عوض کن|بنویس)\s*/, '').trim();
      const editArgs = ext === 'xlsx'
        ? (textToAdd ? ['--append', textToAdd] : null)
        : (textToAdd ? ['--append', textToAdd] : null);
      if (!editArgs) { await sendHtml(chatId, { text: 'چه چیزی اضافه کنم؟ متن را بگو.' }); return; }
      const r = await docs.editDoc(ext, file.path, editArgs);
      if (!r.ok) { await sendHtml(chatId, { text: `ویرایش نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendDocument', chatId, file.path, file.name,
        `ویرایش شد: ${ext} — ${r.paragraphs || r.rows || r.slides || ''} مورد — ${r.verified ? r.verified.bytes : ''} بایت`);
      return;
    }
    if (/تبدیل.*pdf|به pdf/.test(ins)) {
      const outPath = file.path.replace(/\.[^.]+$/, '') + '.pdf';
      const r = await docs.convertDoc(file.path, outPath);
      if (!r.ok) { await sendHtml(chatId, { text: `تبدیل نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendDocument', chatId, outPath, path.basename(outPath), `تبدیل شد به PDF — ${r.verified ? r.verified.bytes : ''} بایت`);
      try { fs.unlinkSync(outPath); } catch { /* ignore */ }
      return;
    }
    const buf = fs.readFileSync(file.path);
    const text = extractOfficeText(buf).slice(0, 100000);
    if (!text.trim()) {
      await sendHtml(chatId, { text: `متن این فایل ${escapeHtml(ext)} خوانده نشد؛ فایل خالی یا خراب است.` });
      return;
    }
    await aiAnalyseText(userId, chatId, file, text, instruction || 'این سند را خلاصه کن و نکته‌های اصلی‌اش را بگو.');
    return;
  }
  if (ext === 'pdf') {
    if (!TOOLS.pdftotext) {
      await sendHtml(chatId, { text: 'pdftotext نصب نیست؛ PDF را نمی‌توانم بخوانم.' });
      return;
    }
    const out = await new Promise((resolve) => {
      execFile('pdftotext', ['-layout', file.path, '-'], { timeout: 30000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => resolve(err ? '' : stdout));
    });
    if (!out.trim()) {
      await sendHtml(chatId, { text: 'متن این PDF خوانده نشد.' });
      return;
    }
    await aiAnalyseText(userId, chatId, file, out.slice(0, 100000), instruction || 'این PDF را خلاصه کن و نکته‌های اصلی‌اش را بگو.');
    return;
  }
  if (file.kind === 'photo' || (file.mime || '').startsWith('image/')) {
    await aiAnalyseImage(userId, chatId, file, instruction || 'این عکس را توصیف کن.');
    return;
  }
  // v6.1 (item 29): audio sent as a *document* (kind 'document',
  // mime audio/*, or a known audio extension) routes here too.
  if (file.kind === 'voice' || file.kind === 'audio' || (file.mime || '').startsWith('audio/') || AUDIO_EXTS.has(ext)) {
    const ins = instruction || '';
    if (/اطلاعات|مشخصات/.test(ins)) {
      const info = await audio.audioInfo(file.path);
      if (!info.ok) { await sendHtml(chatId, { text: `خوانده نشد: ${escapeHtml(info.error || '')}` }); return; }
      await sendHtml(chatId, { text: `<b>♪ اطلاعات صدا:</b>\nمدت: <code>${Math.round(info.duration_sec)} ثانیه</code>\nاندازه: <code>${fmtSize(info.size_bytes)}</code>\nقالب: <code>${escapeHtml(info.format)}</code> — کدک: <code>${escapeHtml(info.codec)}</code>\nنرخ نمونه: <code>${escapeHtml(String(info.sample_rate))}</code> — کانال: <code>${escapeHtml(String(info.channels))}</code>` });
      return;
    }
    const nums = faDigitsToEn(ins).match(/(\d+(?:\.\d+)?)/g) || [];
    if (/برش|ببر|قطع/.test(ins) && nums.length >= 2) {
      const out = file.path.replace(/\.[^.]+$/, '') + '-cut.mp3';
      const r = await audio.cutAudio(file.path, out, Number(nums[0]), Number(nums[1]) - Number(nums[0]));
      if (!r.ok) { await sendHtml(chatId, { text: `برش نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendAudio', chatId, out, path.basename(out), `برش داده شد: ${nums[0]} تا ${nums[1]} ثانیه — مدت جدید ${Math.round(r.duration_sec)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/سرعت|کند|تند|آهسته|سریع/.test(ins) && nums.length >= 1) {
      const factor = Number(nums[0]);
      const out = file.path.replace(/\.[^.]+$/, '') + '-speed.mp3';
      const r = await audio.speedAudio(file.path, out, factor);
      if (!r.ok) { await sendHtml(chatId, { text: `تغییر سرعت نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendAudio', chatId, out, path.basename(out), `سرعت ${factor} برابر شد — مدت جدید ${Math.round(r.duration_sec)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/وکال|صدای خواننده/.test(ins)) {
      const outDir = path.join(os.tmpdir(), `mini-hermes-vocals-${Date.now()}`);
      const r = await audio.isolateVocals(file.path, outDir, { mock: mocks.mockOn('DEMUCS_MOCK') });
      if (!r.ok) { await sendHtml(chatId, { text: `جداسازی وکال نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendAudio', chatId, r.vocals, 'vocals.wav', `وکال جدا شد (${r.mock ? 'تست' : r.model || 'Demucs'}) — ${Math.round(r.duration_sec || 0)} ثانیه`);
      return;
    }
    if (/زیر و بم|تغییر صدا|پیچ/.test(ins) && nums.length >= 1) {
      const st = Number(nums[0]);
      const out = file.path.replace(/\.[^.]+$/, '') + '-pitch.mp3';
      const r = await audio.pitchAudio(file.path, out, st);
      if (!r.ok) { await sendHtml(chatId, { text: `تغییر صدا نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendAudio', chatId, out, path.basename(out), `زیر و بم صدا ${st} نیم‌پرده عوض شد — مدت جدید ${Math.round(r.duration_sec || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/فید|محو/.test(ins) && nums.length >= 2) {
      const out = file.path.replace(/\.[^.]+$/, '') + '-fade.mp3';
      const r = await audio.fadeAudio(file.path, out, Number(nums[0]), Number(nums[1]));
      if (!r.ok) { await sendHtml(chatId, { text: `فید نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendAudio', chatId, out, path.basename(out), `فید اعمال شد: ورود ${nums[0]} ثانیه، خروج ${nums[1]} ثانیه — مدت جدید ${Math.round(r.duration_sec || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/تبدیل.*(mp3|wav|ogg|m4a|flac)/.test(ins)) {
      const fmt = (ins.match(/(mp3|wav|ogg|m4a|flac)/) || [])[1] || 'mp3';
      const out = file.path.replace(/\.[^.]+$/, '') + '-converted.' + fmt;
      const r = await audio.convertAudio(file.path, out);
      if (!r.ok) { await sendHtml(chatId, { text: `تبدیل صدا نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendAudio', chatId, out, path.basename(out), `صدا به ${fmt} تبدیل شد — مدت ${Math.round(r.duration_sec || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    await aiAnalyseAudio(userId, chatId, file, instruction || 'این صدا را پیاده کن و خلاصه‌اش را بگو.');
    return;
  }
  // v6.1 (item 29): video sent as a *document* (kind 'document',
  // mime video/*, or a known video extension) routes here too.
  if (file.kind === 'video' || (file.mime || '').startsWith('video/') || VIDEO_EXTS.has(ext)) {
    const vins = instruction || '';
    // Embedded subtitles: extract the real muxed track, never invent one.
    if (/زیرنویس.*(جدا|استخراج)|استخراج زیرنویس/.test(vins)) {
      const out = file.path.replace(/\.[^.]+$/, '') + '-sub.srt';
      const r = await media.extractSubtitles(file.path, out);
      if (!r.ok) { await sendHtml(chatId, { text: `زیرنویس جدا نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendDocument', chatId, out, path.basename(out), `زیرنویس داخلی جدا شد: ${r.subtitleTracks || ''} ترک${r.lang ? ` (${r.lang})` : ''}، ${r.verified ? r.verified.bytes : ''} بایت`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    const vnums = faDigitsToEn(vins).match(/(\d+(?:\.\d+)?)/g) || [];
    // Crop/resize first: «برش قاب» must not fall into the time-trim below.
    if (/کراپ|برش قاب/.test(vins) && vnums.length >= 2) {
      const out = file.path.replace(/\.[^.]+$/, '') + '-crop.mp4';
      const r = await media.cropVideo(file.path, out, Number(vnums[0]), Number(vnums[1]), 0, 0);
      if (!r.ok) { await sendHtml(chatId, { text: `برش قاب نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendVideo', chatId, out, path.basename(out), `قاب ویدیو برش داده شد: ${vnums[0]}×${vnums[1]} — مدت ${Math.round((r.info && r.info.duration_sec) || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/تغییر اندازه|ریسایز/.test(vins) && vnums.length >= 2) {
      const out = file.path.replace(/\.[^.]+$/, '') + '-resize.mp4';
      const r = await media.resizeVideo(file.path, out, Number(vnums[0]), Number(vnums[1]));
      if (!r.ok) { await sendHtml(chatId, { text: `تغییر اندازه نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendVideo', chatId, out, path.basename(out), `اندازه‌ی ویدیو ${vnums[0]}×${vnums[1]} شد — مدت ${Math.round((r.info && r.info.duration_sec) || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/برش|ببر|کوتاه/.test(vins) && vnums.length >= 2) {
      const out = file.path.replace(/\.[^.]+$/, '') + '-cut.mp4';
      const r = await media.trimVideo(file.path, out, Number(vnums[0]), Number(vnums[1]) - Number(vnums[0]));
      if (!r.ok) { await sendHtml(chatId, { text: `برش ویدیو نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendVideo', chatId, out, path.basename(out), `ویدیو برش داده شد: ${vnums[0]} تا ${vnums[1]} ثانیه — مدت جدید ${Math.round((r.info && r.info.duration_sec) || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/سرعت|کند|تند|آهسته|سریع/.test(vins) && vnums.length >= 1) {
      const out = file.path.replace(/\.[^.]+$/, '') + '-speed.mp4';
      const r = await media.speedVideo(file.path, out, Number(vnums[0]));
      if (!r.ok) { await sendHtml(chatId, { text: `تغییر سرعت ویدیو نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendVideo', chatId, out, path.basename(out), `سرعت ویدیو ${vnums[0]} برابر شد — مدت جدید ${Math.round((r.info && r.info.duration_sec) || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/قاب|فریم|عکس از/.test(vins)) {
      const out = file.path.replace(/\.[^.]+$/, '') + '-frame.jpg';
      const r = await media.grabFrame(file.path, out, vnums.length ? Number(vnums[0]) : 1);
      if (!r.ok) { await sendHtml(chatId, { text: `قاب گرفته نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendPhoto', chatId, out, path.basename(out), `قاب ویدیو در ثانیه‌ی ${vnums[0] || 1} — ${r.verified ? r.verified.bytes : ''} بایت`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/درجه‌بندی|گرید|رنگ سینمایی/.test(vins)) {
      const preset = /وینتیج|vintage/.test(vins) ? 'vintage' : /سیاه‌سفید|سیاه|bw/.test(vins) ? 'bw' : /گرم|warm/.test(vins) ? 'warm' : /سرد|cold/.test(vins) ? 'cold' : 'cinematic';
      const out = file.path.replace(/\.[^.]+$/, '') + '-grade.mp4';
      const r = await media.gradeVideo(file.path, out, preset);
      if (!r.ok) { await sendHtml(chatId, { text: `درجه‌بندی نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendVideo', chatId, out, path.basename(out), `درجه‌بندی رنگ اعمال شد (${preset}) — مدت ${Math.round((r.info && r.info.duration_sec) || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/عمودی/.test(vins)) {
      const out = file.path.replace(/\.[^.]+$/, '') + '-vertical.mp4';
      const r = await media.verticalVideo(file.path, out);
      if (!r.ok) { await sendHtml(chatId, { text: `عمودی نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendVideo', chatId, out, path.basename(out), `ویدیو عمودی شد (پس‌زمینه‌ی محو) — مدت ${Math.round((r.info && r.info.duration_sec) || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/فشرده|کم‌حجم/.test(vins)) {
      const out = file.path.replace(/\.[^.]+$/, '') + '-small.mp4';
      const r = await media.compressVideo(file.path, out);
      if (!r.ok) { await sendHtml(chatId, { text: `فشرده‌سازی نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendVideo', chatId, out, path.basename(out), `ویدیو فشرده شد — ${r.verified ? r.verified.bytes : ''} بایت، مدت ${Math.round((r.info && r.info.duration_sec) || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/واترمارک/.test(vins)) {
      const text = vins.replace(/.*واترمارک\s*/, '').trim() || 'Mini-Hermes';
      const out = file.path.replace(/\.[^.]+$/, '') + '-wm.mp4';
      const r = await media.watermarkVideo(file.path, out, text);
      if (!r.ok) { await sendHtml(chatId, { text: `واترمارک نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendVideo', chatId, out, path.basename(out), `واترمارک «${text}» روی ویدیو خورد — مدت ${Math.round((r.info && r.info.duration_sec) || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    if (/متن روی ویدیو|نوشته روی ویدیو/.test(vins)) {
      const text = vins.replace(/.*(?:متن روی ویدیو|نوشته روی ویدیو)\s*/, '').trim();
      if (!text) { await sendHtml(chatId, { text: 'متن را بگو؛ مثلاً «متن روی ویدیو سلام دنیا».' }); return; }
      const out = file.path.replace(/\.[^.]+$/, '') + '-text.mp4';
      const r = await media.burnTextVideo(file.path, out, text);
      if (!r.ok) { await sendHtml(chatId, { text: `متن روی ویدیو نشد: ${escapeHtml(r.error || '')}` }); return; }
      await sendTelegramFile('sendVideo', chatId, out, path.basename(out), `متن «${text}» روی ویدیو نوشته شد — مدت ${Math.round((r.info && r.info.duration_sec) || 0)} ثانیه`);
      try { fs.unlinkSync(out); } catch { /* ignore */ }
      return;
    }
    // Subtitle creation: extract audio -> model transcription -> SRT
    // with EVEN timing (stated plainly as approximate — Whisper is
    // not installed, so word-exact timing does not exist here).
    if (/زیرنویس بساز/.test(instruction || '')) {
      await makeSubtitlesFromVideo(userId, chatId, file);
      return;
    }
    await aiAnalyseVideo(userId, chatId, file, instruction || 'این ویدیو را توصیف کن.');
    return;
  }
  // ZIP family (.zip/.epub/.apk/.jar are all ZIPs): list the real
  // contents; extract a named entry and send it as a document.
  if (ZIP_EXTS.has(ext)) {
    const buf = fs.readFileSync(file.path);
    const entries = listZipEntries(buf);
    if (!entries.length) {
      await sendHtml(chatId, { text: `فایل ${escapeHtml(ext)} خوانده نشد؛ آرشیو خالی یا خراب است.` });
      return;
    }
    const ins = (instruction || '').trim();
    const query = ins.replace(/^(استخراج|باز کن|بیرون بکش|فایل)\s*/g, '').trim().toLowerCase();
    const hit = query ? entries.find((e) => e.name.toLowerCase().includes(query) || query.includes(e.name.toLowerCase())) : null;
    if (hit) {
      try {
        const data = extractZipEntry(buf, hit);
        const outPath = path.join(os.tmpdir(), `mini-hermes-${userId}-${Date.now()}-${path.basename(hit.name) || 'file'}`);
        fs.writeFileSync(outPath, data);
        const v = await work.verifyFile(outPath);
        await sendTelegramFile('sendDocument', chatId, outPath, path.basename(hit.name), `از آرشیو بیرون کشیده شد: ${escapeHtml(hit.name)} — ${v.bytes} بایت`);
        try { fs.unlinkSync(outPath); } catch { /* ignore */ }
      } catch (e) {
        await sendHtml(chatId, { text: `بیرون کشیدن نشد: ${escapeHtml(e.message)}` });
      }
      return;
    }
    const shown = entries.slice(0, 25);
    const lines = [`<b>❏ آرشیو ${escapeHtml(file.name)}:</b> <code>${entries.length}</code> فایل`];
    for (const e of shown) lines.push(`• ${escapeHtml(e.name)} — ${fmtSize(e.uncompSize)}`);
    if (entries.length > 25) lines.push(`و ${entries.length - 25} فایل دیگر…`);
    lines.push('برای بیرون کشیدن یکی، نامش را بفرست؛ مثلاً «استخراج AndroidManifest.xml».');
    await sendHtml(chatId, { text: lines.join('\n') });
    return;
  }
  // TAR / gzip: list a .tar, decompress a .gz (.tar.gz lists the tar
  // inside). Extraction by name, same as ZIP above.
  if (ext === 'tar' || ext === 'gz' || ext === 'tgz') {
    const zlib = require('node:zlib');
    let buf = fs.readFileSync(file.path);
    let baseName = file.name;
    if (ext === 'gz' || ext === 'tgz') {
      try { buf = zlib.gunzipSync(buf); } catch (e) {
        await sendHtml(chatId, { text: `باز کردن gzip نشد: ${escapeHtml(e.message)}` });
        return;
      }
      baseName = baseName.replace(/\.tgz$/i, '.tar').replace(/\.gz$/i, '');
    }
    const isTar = ext === 'tar' || /\.tar$/i.test(baseName);
    if (!isTar) {
      const outPath = path.join(os.tmpdir(), `mini-hermes-${userId}-${Date.now()}-${path.basename(baseName) || 'file'}`);
      fs.writeFileSync(outPath, buf);
      const v = await work.verifyFile(outPath);
      await sendTelegramFile('sendDocument', chatId, outPath, path.basename(baseName), `از gzip باز شد: ${escapeHtml(baseName)} — ${v.bytes} بایت`);
      try { fs.unlinkSync(outPath); } catch { /* ignore */ }
      return;
    }
    const entries = listTarEntries(buf);
    if (!entries.length) {
      await sendHtml(chatId, { text: `فایل ${escapeHtml(ext)} خوانده نشد؛ آرشیو خالی یا خراب است.` });
      return;
    }
    const ins = (instruction || '').trim();
    const query = ins.replace(/^(استخراج|باز کن|بیرون بکش|فایل)\s*/g, '').trim().toLowerCase();
    const hit = query ? entries.find((e) => e.name.toLowerCase().includes(query) || query.includes(e.name.toLowerCase())) : null;
    if (hit) {
      const data = buf.subarray(hit.dataStart, hit.dataEnd);
      const outPath = path.join(os.tmpdir(), `mini-hermes-${userId}-${Date.now()}-${path.basename(hit.name) || 'file'}`);
      fs.writeFileSync(outPath, data);
      const v = await work.verifyFile(outPath);
      await sendTelegramFile('sendDocument', chatId, outPath, path.basename(hit.name), `از آرشیو بیرون کشیده شد: ${escapeHtml(hit.name)} — ${v.bytes} بایت`);
      try { fs.unlinkSync(outPath); } catch { /* ignore */ }
      return;
    }
    const shown = entries.slice(0, 25);
    const lines = [`<b>❏ آرشیو ${escapeHtml(file.name)}:</b> <code>${entries.length}</code> فایل`];
    for (const e of shown) lines.push(`• ${escapeHtml(e.name)} — ${fmtSize(e.size)}`);
    if (entries.length > 25) lines.push(`و ${entries.length - 25} فایل دیگر…`);
    lines.push('برای بیرون کشیدن یکی، نامش را بفرست.');
    await sendHtml(chatId, { text: lines.join('\n') });
    return;
  }
  // RAR / 7z: genuinely impossible with Node built-ins — say so plainly
  // with the reason, never propose it. (A 7z/unrar binary would be
  // needed; none is in the readiness check.)
  if (ext === 'rar' || ext === '7z') {
    await sendHtml(chatId, { text: `قالب ${escapeHtml(ext)} را نمی‌توانم باز کنم؛ ابزار آن (unrar/7z) نصب نیست. فایل نگه داشته شد.` });
    return;
  }
  await sendHtml(chatId, { text: `قالب <code>${escapeHtml(ext || file.kind)}</code> را نمی‌توانم بخوانم. فایل نگه داشته شد؛ اگر کارت خاصی با آن داری بگو.` });
}

// Receive a file: immediate ack (name, type, size), download, analyse.
// The document handler runs BEFORE any text handling; a caption on the
// file is the instruction for THAT file.
async function handleFileMessage(msg, instruction, opts = {}) {
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  const info = fileInfoFromMessage(msg);
  if (!info) return false;
  // 20 MB hard limit (Telegram's), checked before any download.
  if (info.size > MAX_DOWNLOAD_BYTES) {
    await sendHtml(chatId, { text: `<b>❏ ${escapeHtml(info.name)}</b>\n${UI_TEXT.fileTooBig}` });
    return true;
  }
  // Immediate acknowledgement naming file, type and size — never silence.
  const ack = await sendHtml(chatId, {
    text: `<b>❏ فایل رسید:</b> <code>${escapeHtml(info.name)}</code>\nنوع: ${kindLabel(info)} — اندازه: <code>${fmtSize(info.size)}</code>`,
    reply_to_message_id: msg.message_id,
  });
  await sendAction(chatId, 'typing');
  const safeName = info.name.replace(/[^A-Za-z0-9._\-آ-ی\u200C]/g, '_').slice(0, 80) || 'file';
  const destPath = path.join(os.tmpdir(), `mini-hermes-${userId}-${Date.now()}-${safeName}`);
  let downloaded;
  try {
    downloaded = await downloadTelegramFile(info.fileId, destPath);
  } catch (err) {
    await editHtml(chatId, ack.message_id, `<b>❏ ${escapeHtml(info.name)}</b>\nدانلود فایل نشد: ${escapeHtml(err.message)}`);
    return true;
  }
  markTurnTool(userId, 'download'); // v5 anti-fake: a real tool ran in this turn
  // The working file replaces the previous one (old file deleted).
  const prev = lastFile.get(userId);
  if (prev && prev.path !== destPath) { try { fs.unlinkSync(prev.path); } catch { /* ignore */ } }
  const file = { path: destPath, name: info.name, kind: info.kind, mime: info.mime, size: downloaded.size, chatId, receivedAt: Date.now() };
  lastFile.set(userId, file);
  // /gif pending or forced: GIF flow instead of analysis.
  const gifReq = pendingGif.get(userId);
  if (opts.forceGif || gifReq) {
    pendingGif.delete(userId);
    await makeGifFlow(userId, chatId, file, opts.forceGif ? (instruction || '') : (gifReq.text || (instruction || '')));
    return true;
  }
  const task = instruction || (msg.caption || '');
  try {
    await analyseFile(userId, chatId, file, task);
  } catch (err) {
    console.log('[mini-hermes] file analyse failed:', err.message);
    await sendHtml(chatId, { text: `خواندن فایل نشد: ${escapeHtml(err.message)}` });
  }
  return true;
}

// Inline mode: @MiniXhermes_bot <question> in any chat/PV.
// Allowlisted only — anyone else gets an empty result with a short
// note, never the answer. The sent article carries a [minihermes]
// marker so a reply to it continues the conversation.
// NOTE: inline mode ALSO needs enabling in BotFather (/setinline for
// @MiniXhermes_bot) — a one-minute step the owner does on his phone.
async function handleInlineQuery(q) {
  if (!q.from || !ALLOWED_USERS.has(q.from.id)) {
    await tg('answerInlineQuery', {
      inline_query_id: q.id, results: [],
      switch_pm_text: 'فقط برای کاربران مجاز',
      switch_pm_parameter: 'denied',
    }).catch(() => {});
    return;
  }
  const question = (q.query || '').trim();
  if (!question) {
    await tg('answerInlineQuery', { inline_query_id: q.id, results: [] }).catch(() => {});
    return;
  }
  const aborter = new AbortController();
  const timer = setTimeout(() => aborter.abort(), 20000);
  let answer = '';
  try {
    const system = SYSTEM_PROMPT + '\n' + liveFactsText();
    const { stream, isJson, model: usedModel, ms: firstByteMs } = await geminiStreamBody([
      { role: 'system', content: system },
      { role: 'user', content: question },
    ], aborter.signal, userModel(q.from.id));
    if (usedModel && firstByteMs) recordModelLatency(usedModel, firstByteMs);
    if (isJson) {
      const raw = await new Response(stream).text();
      answer = JSON.parse(raw).choices?.[0]?.message?.content || '';
    } else {
      await readSse(stream, (delta) => { answer += delta; });
    }
  } catch (err) {
    console.log('[mini-hermes] inline AI failed:', err.message);
    // v6.4: Gemini down in inline mode too — one short fallback try
    // (TokenRouter first). Best-effort; the empty-result path below
    // stands if it fails. Budget 20 s: inline answers must be fast.
    try {
      const fb = await tryFallbackLanes([
        { role: 'system', content: system },
        { role: 'user', content: question },
      ], { timeoutMs: 12000, budgetMs: 20000 });
      if (fb.ok) answer = fb.text;
    } catch { /* empty-result path below stands */ }
  } finally { clearTimeout(timer); }
  if (!answer.trim()) {
    await tg('answerInlineQuery', {
      inline_query_id: q.id, results: [],
      switch_pm_text: 'خطا؛ دوباره تلاش کن', switch_pm_parameter: 'retry',
    }).catch(() => {});
    return;
  }
  await tg('answerInlineQuery', {
    inline_query_id: q.id,
    results: [{
      type: 'article',
      id: `a${Date.now()}`,
      title: 'مینی‌هرمس',
      description: answer.slice(0, 100),
      input_message_content: { message_text: `${answer}\n[minihermes]` },
    }],
  }).catch(() => {});
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// v4 SMART MODE helpers -----------------------------------------------------
// A bare city name ("کرج") is a weather question, not small talk.
const BARE_CITY_STOPLIST = new Set(['چرا', 'چی', 'چیست', 'کی', 'کجا', 'چطور', 'چقدر', 'چه', 'که', 'این', 'آن', 'من', 'تو', 'او', 'ما', 'شما', 'خیلی', 'واقعا', 'واقعاً', 'آره', 'نه', 'باشه', 'سلام', 'ممنون', 'مرسی', 'چطوری', 'خوبی', 'خوب', 'بله', 'خیر', 'لطفا', 'لطفاً', 'بگو', 'ببین', 'حله', 'چشم', 'هی', 'هلو', 'درود', 'خداحافظ', 'تشکر', 'سهمیه', 'قیمت', 'دلار', 'هوا', 'آب', 'امروز', 'فردا', 'دیروز', 'چند', 'کدوم']);
async function tryBareCityWeather(chatId, userId, cleanText) {
  const t = cleanText.trim().replace(/[؟?!.]+$/, '');
  if (!t || BARE_CITY_STOPLIST.has(t)) return false;
  const words = t.split(/\s+/);
  if (words.length > 3 || !/^[\u0600-\u06FF\u200C\s]+$/.test(t)) return false;
  // Instant: Iranian city alias table (no network).
  if (live.FA_CITY_ALIASES[live.normalizeFaName(t)] || live.FA_CITY_ALIASES[t]) {
    await handleLiveWeather(chatId, userId, t);
    return true;
  }
  // One network geocode attempt for a single plausible place name.
  // A miss falls through to the AI — never an error by itself.
  if (words.length === 1 && t.length >= 3) {
    const g = await live.geocodePlace(t);
    if (g.ok) {
      await handleLiveWeather(chatId, userId, t);
      return true;
    }
  }
  return false;
}

// v4.1 — commands cancel every pending prompt: a slash command is
// NEVER consumed as the answer to a pending question. (Proven
// 2026-12-01: /start was swallowed by a pending state and answered
// with the game-genre question instead of the welcome card — the
// weather/currency prompt checks had no '/' guard.) Login flows keep
// their own blocks below (they must close their sessions); this only
// clears the prompt sets, which need no cleanup.
function clearPendingPrompts(userId) {
  awaitingWeatherCity.delete(userId);
  awaitingCurrency.delete(userId);
  awaitingBrowserUrl.delete(userId);
  awaitingEdit.delete(userId);
  awaitingSync.delete(userId);
  pendingGif.delete(userId);
  pendingSkill.delete(userId);
}

// v4.1 — URL scan without intent words: for explicit contexts (/stream
// command, a bare rtmps:// key) the links alone are the request.
const RTMP_URL_RE = /rtmps?:\/\/[^\s<>"'()]+/gi;
const HTTP_URL_RE = /https?:\/\/[^\s<>"'()]+/gi;
function scanStreamUrls(text) {
  const t = String(text || '');
  const clean = (u) => u.replace(/[.,;!?)\]}»]+$/, '');
  const rtmps = (t.match(RTMP_URL_RE) || []).map(clean);
  const https = (t.match(HTTP_URL_RE) || []).map(clean);
  const mediaUrl = https.find((u) => /\.(mkv|mp4|webm)(\?[^#\s]*)?(#\S*)?$/i.test(u)) || null;
  const m = mediaUrl && mediaUrl.match(/\.(mkv|mp4|webm)/i);
  return { mediaUrl, rtmpUrl: rtmps[0] || null, kind: m ? m[1].toLowerCase() : (rtmps.length ? 'rtmp' : null) };
}

// v4.1 — active RTMP-ingest pushes: chatId -> { id, file, title, startedAt }.
const rtmpPushes = new Map();

// v6 — half-sent stream pairs: chatId -> { mediaUrl?, rtmpUrl?, at }.
// The media link and the rtmps key often arrive as two separate
// messages; the first half waits here up to 30 min for the second
// (see stream.js rememberStreamPart). Only URLs are stored, never
// the full key in any reply — the key itself is never logged.
const pendingStreamParts = new Map();

// v4.1 — RTMP-ingest flow: download the media file for real, then push
// it with ffmpeg to the Telegram live-stream ingest key. Works in DM
// AND in groups, with NO userbot login (the key itself is the
// destination). Reports each real stage; never claims "live" before
// ffmpeg is actually pushing.
async function startRtmpFlow(chatId, mediaUrl, rtmpUrl) {
  const masked = streamMod.maskRtmpUrl(rtmpUrl);
  pendingStreamParts.delete(chatId); // the pair is complete; drop any stored half
  const status = await sendHtml(chatId, { text: `► پخش زنده — در حال دانلود فایل…\n<code>${escapeHtml(masked)}</code>` });
  const statusId = status && status.message_id;
  const editStatus = async (text, markup) => {
    if (statusId) await editHtml(chatId, statusId, text, markup);
    else await sendHtml(chatId, { text, reply_markup: markup });
  };
  // Stop any previous RTMP push in this chat first.
  const prev = rtmpPushes.get(chatId);
  if (prev) {
    streamMod.stopRtmpPush(prev.id);
    rtmpPushes.delete(chatId);
  }
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-hermes-rtmp-'));
  let dl = await streamMod.downloadDirectFile(mediaUrl, outDir);
  if (!dl.ok && dl.refused) {
    // v6.4: the content was positively not media (a watch/preview
    // page, not the file) — yt-dlp cannot fix that, and the honest
    // message is the answer, not a "download failed" frame with two
    // errors. dl.error is the exact message, shown alone.
    await editStatus(escapeHtml(dl.error || ''));
    return;
  }
  if (!dl.ok) {
    // Direct curl failed — try yt-dlp (it handles more URL shapes).
    const dl2 = await media.downloadMedia(mediaUrl, outDir, {});
    if (dl2.ok && dl2.out && fs.existsSync(dl2.out)) dl = { ok: true, out: dl2.out, bytes: fs.statSync(dl2.out).size };
    else {
      await editStatus(`دانلود فایل نشد.\n• مستقیم: ${escapeHtml(dl.error || '')}\n• yt-dlp: ${escapeHtml((dl2 && dl2.error) || '')}`);
      return;
    }
  }
  if (!dl.out || !fs.existsSync(dl.out)) {
    await editStatus('دانلود فایل نشد: فایل ساخته نشد.');
    return;
  }
  const sizeMb = (dl.bytes || fs.statSync(dl.out).size || 0) / 1048576;
  const title = path.basename(dl.out);
  await editStatus(`► پخش زنده — فایل دانلود شد (${sizeMb.toFixed(1)} مگابایت)، در حال اتصال به پخش زنده…\n<code>${escapeHtml(masked)}</code>`);
  // v6.4: the push reports its own death. A push that stalls (no
  // bytes for 30 s) or ends (file finished / ffmpeg died) edits this
  // same status message — the user is told, instead of the message
  // saying "in progress" forever while nothing plays.
  const push = await streamMod.startRtmpPush(dl.out, rtmpUrl, {
    contentType: dl.contentType || null,
    onStall: (st) => editStatus(`► پخش زنده قطع شد — ${escapeHtml(st.error || 'داده‌ای به تلگرام نمی‌رسد.')}\nفایل: <code>${escapeHtml(title)}</code>`, streamKeyboard()),
    onEnd: (st) => editStatus(st.state === 'ended'
      ? `► پخش زنده تمام شد — فایل به پایان رسید.\nفایل: <code>${escapeHtml(title)}</code>`
      : `► پخش زنده قطع شد — ${escapeHtml(st.error || 'پخش ناگهان تمام شد.')}\nفایل: <code>${escapeHtml(title)}</code>`, streamKeyboard()),
  });
  if (!push.ok) {
    if (push.refused) {
      // v6.4: validation refusal — the honest message alone, never
      // raw ffmpeg stderr and never the generic "شروع نشد" prefix.
      await editStatus(escapeHtml(push.error || ''));
      return;
    }
    await editStatus(`پخش زنده شروع نشد: ${escapeHtml(push.error || '')}\n<code>${escapeHtml(masked)}</code>`);
    return;
  }
  rtmpPushes.set(chatId, { id: push.id, file: dl.out, title, startedAt: Date.now() });
  await editStatus(`► پخش زنده شروع شد — در حال پخش است.\nفایل: <code>${escapeHtml(title)}</code> (${sizeMb.toFixed(1)} مگابایت)\nمقصد: <code>${escapeHtml(masked)}</code>\n${escapeHtml(push.argsNote || '')}\nاولین داده‌ها به تلگرام رسید — جریان پخش تایید شد.\nحالا تو گروه وارد «پخش زنده» شو تا ببینی؛ اگر قطع شد همین‌جا خبرت می‌کنم.\nبرای توقف، دکمه‌ی توقف را بزن.`, streamKeyboard());
}

// v4: a free-text stream request ("اینو استریم کن" + link) either starts
// a real stream or says exactly what is missing — never a generic error.
// v4.1: RTMP ingest works in DM and in groups with no login; the
// userbot voice-chat path stays only for media-without-a-key in groups.
async function handleFreeTextStream(chatId, userId, sr, msg) {
  const isGroup = msg.chat.type === 'group' || msg.chat.type === 'supergroup';
  // NOTE: mediaUrl comes ONLY from sr.mediaUrl — sr.url is the legacy
  // first-URL field (an rtmp key when there is no media link) and must
  // never be treated as a downloadable file.
  const mediaUrl = sr.mediaUrl || null;
  const rtmpUrl = sr.rtmpUrl || null;
  if (rtmpUrl && mediaUrl) {
    await startRtmpFlow(chatId, mediaUrl, rtmpUrl);
    return;
  }
  if (rtmpUrl && !mediaUrl) {
    // v6: the file link may have arrived in an earlier message — the
    // pair combines across messages (30 min), it is not lost.
    const pair = streamMod.rememberStreamPart(pendingStreamParts, chatId, { rtmpUrl });
    if (pair) {
      await startRtmpFlow(chatId, pair.mediaUrl, pair.rtmpUrl);
      return;
    }
    await sendHtml(chatId, { text: 'کلید پخش زنده (rtmps) را فرستادی، ولی لینک فایل را نفرستادی — بدون فایل چیزی برای پخش نیست. لینک مستقیم فایل (mkv/mp4/webm) را هم بفرست تا همان را زنده پخش کنم.' });
    return;
  }
  if (mediaUrl && !rtmpUrl) {
    // v6: the rtmps key may have arrived in an earlier message.
    const pair = streamMod.rememberStreamPart(pendingStreamParts, chatId, { mediaUrl });
    if (pair) {
      await startRtmpFlow(chatId, pair.mediaUrl, pair.rtmpUrl);
      return;
    }
    if (!isGroup) {
      await sendHtml(chatId, { text: 'لینک فایل را فرستادی. برای پخش زنده بدون یوزربات، لینک rtmps پخش زنده‌ی تلگرام را هم بفرست (همان کلیدی که تلگرام برای «پخش زنده» می‌دهد)؛ یا در گروه بنویس «پخش کن» تا از راه یوزربات پخش کنم.' });
      return;
    }
    const env = await userbotEnv();
    const loggedIn = userbotLoggedIn();
    if (!loggedIn || !env || !env.telethon) {
      await sendHtml(chatId, { text: streamMod.streamRequestReply({ loggedIn, env: env || {}, url: sr.url, kind: sr.kind }) });
      return;
    }
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-hermes-stream-'));
    const dl = await media.downloadMedia(mediaUrl, outDir, {});
    if (!dl.ok || !dl.out || !fs.existsSync(dl.out)) {
      await sendHtml(chatId, { text: `دانلود لینک نشد: ${escapeHtml((dl && dl.error) || 'فایل ساخته نشد')}` });
      return;
    }
    const ctrl = streamControllerFor(chatId);
    const r = await ctrl.start(chatId, dl.out, path.basename(dl.out));
    if (!r.ok) {
      if (r.fallback === 'file') {
        await sendHtml(chatId, { text: UI_TEXT.streamFallbackFile });
        await sendTelegramFile('sendVideo', chatId, dl.out, path.basename(dl.out));
        return;
      }
      await sendHtml(chatId, { text: `پخش نشد: ${escapeHtml(r.error || '')}` });
      return;
    }
    await sendHtml(chatId, { text: streamStatusText(ctrl, chatId), reply_markup: streamKeyboard() });
    return;
  }
  await sendHtml(chatId, { text: UI_TEXT.streamAskFile });
}

// Answer flow: local commands first, then placeholder reply -> stream ->
// throttled edits -> final edit. On any error the placeholder is edited
// to a short honest Persian line, so it is never left stuck.
// ---------------------------------------------------------------------------

// Batch K port — run a tapped skill with the live status pill: a
// Thinking… line is sent first and edited in place with the real
// result (or the honest error). The pill covers skill/tool runs, not
// just AI answers.
// v6.3 — run a skill with LIVE status (umbrella order 2026-12-02 00:12):
// one status message, edited in place, with a real Stop button. Reuses
// the existing task infrastructure (runningTasks, task:stop, editTaskMessage,
// stopKeyboard, statusPill) — no second status system. Stop is honoured:
// after the run, a cancelled task sends nothing (the result is dropped,
// not delivered after a stop). The 3s tick refreshes the elapsed seconds
// while the skill runs, so the activity is visible moment-by-moment.
// Returns null when another task is already running (guard message sent),
// {cancelled:true} when stopped, else {r, statusMsg, task}.
async function runSkillLive(chatId, userId, name, args) {
  if (runningTasks.has(userId)) {
    await sendHtml(chatId, { text: 'یک کار در حال اجراست؛ اول آن را با /cancel لغو کن.' });
    return null;
  }
  const id = `t${Date.now()}-${++taskCounter}`;
  const startedAt = Date.now();
  const task = { id, chatId, userId, cancelled: false, paused: false, messageId: null, lastText: '' };
  runningTasks.set(userId, task);
  let statusMsg = null;
  try {
    const sent = await tg('sendMessage', {
      chat_id: chatId,
      text: presentation.statusPill(startedAt, 'thinking').text,
      reply_markup: stopKeyboard(id),
    });
    statusMsg = sent && sent.message_id;
    task.messageId = statusMsg;
  } catch { statusMsg = null; }
  // Umbrella bar (2026-12-02 00:12): per-step live status. Long-task
  // modules emit {phase,label,pct} through c.onProgress (skills.js
  // ctxDefaults passes it through); the pill is re-rendered with the
  // latest step (throttled to 1 s so Telegram is not spammed) and the
  // 3 s tick re-renders the latest step instead of the generic pill.
  // shouldStop() is the Stop button: a skill that cooperates aborts
  // as soon as he taps it.
  let lastProgressText = null;
  let lastEditAt = 0;
  const onProgress = (ev) => {
    if (!ev || task.cancelled || !statusMsg) return;
    const phase = ev.phase || 'working';
    const label = ev.label || ev.step || ev.detail || '';
    const pct = (typeof ev.pct === 'number') ? ` ${Math.round(ev.pct)}٪` : '';
    lastProgressText = presentation.statusPill(startedAt, phase, label ? `${label}${pct}` : (pct ? pct.trim() : '')).text;
    const now = Date.now();
    if (now - lastEditAt >= 1000) {
      lastEditAt = now;
      editTaskMessage(task, lastProgressText, stopKeyboard(id));
    }
  };
  const tick = setInterval(() => {
    if (!task.cancelled && statusMsg) {
      editTaskMessage(task, lastProgressText || presentation.statusPill(startedAt, 'thinking').text, stopKeyboard(id));
    }
  }, 3000);
  tick.unref?.();
  let r;
  try {
    r = await skillsMod.runSkill(name, args, { userId, chatId, onProgress, shouldStop: () => task.cancelled });
  } catch (err) {
    r = { ok: false, error: err.message || String(err) };
  } finally { clearInterval(tick); }
  runningTasks.delete(userId);
  if (task.cancelled) return { cancelled: true };
  return { r, statusMsg, task };
}

async function runSkillWithStatus(chatId, userId, sk, inputText) {
  const live = await runSkillLive(chatId, userId, sk.name, { query: inputText, text: inputText });
  if (!live || live.cancelled) return;
  const { r, statusMsg } = live;
  const finish = async (text, markup) => {
    if (statusMsg) await editHtml(chatId, statusMsg, text, markup);
    else await sendHtml(chatId, markup ? { text, reply_markup: markup } : { text });
  };
  if (r.needsApproval) {
    // temp-approval proposal — same rule as the /skill path above:
    // checked before !r.ok because propose() returns ok:true.
    const kind = r.confirmKind || (r.path ? 'file-delete' : 'skill-confirm');
    const detail = r.confirmDetail || r.path || r.proposalText || '';
    await finish('در انتظار تایید — کارت تایید پایین را ببین.');
    await createConfirm({ chat: { id: chatId }, from: { id: userId }, message_id: statusMsg }, kind, detail, { skillName: sk.name, skillArgs: { ...(r.executeArgs || {}), approved: true } });
    return;
  }
  if (!r.ok) {
    if (r.needsConfirm) {
      // Approval gate (user 2026-12-02 00:20) — same generic trigger as
      // the /skill path: any skill's needsConfirm gets a تایید/لغو card.
      const kind = r.confirmKind || (r.path ? 'file-delete' : 'skill-confirm');
      const detail = r.confirmDetail || r.path || r.error || '';
      await finish('در انتظار تایید — کارت تایید پایین را ببین.');
      // Prefer the skill's exact re-run args (r.confirmArgs): a
      // multi-action skill loses its action on a bare query/text
      // re-run, so the تایید would execute the wrong action.
      await createConfirm({ chat: { id: chatId }, from: { id: userId }, message_id: statusMsg }, kind, detail, { skillName: sk.name, skillArgs: r.confirmArgs || { query: inputText, text: inputText } });
      return;
    }
    await finish(`مهارت «${escapeHtml(sk.name)}» ${r.missing ? 'هنوز وصل نیست' : 'خطا داد'}: ${escapeHtml(r.error || '')}`);
    return;
  }
  // Same delivery rule as /skill: a produced file is SENT, not announced.
  if (r.ok && typeof r.out === 'string' && fs.existsSync(r.out)) {
    const fileOut = r;
    const ext = (fileOut.out.split('.').pop() || '').toLowerCase();
    const method = ext === 'jpg' || ext === 'jpeg' || ext === 'png' ? 'sendPhoto'
      : ext === 'mp4' || ext === 'mov' ? 'sendVideo'
      : ext === 'mp3' ? 'sendAudio' : 'sendDocument';
    const verifiedPart = fileOut.verified && typeof fileOut.verified.bytes === 'number'
      ? ` · ${fileOut.verified.bytes.toLocaleString('en-US')} بایت تاییدشده روی دیسک` : '';
    const caption = fileOut.title
      ? `${fileOut.title}${fileOut.year ? ` (${fileOut.year})` : ''} — ${fileOut.source || sk.name}${verifiedPart}`
      : `${sk.name}: فایل فرستاده شد${verifiedPart}.`;
    await sendTelegramFile(method, chatId, fileOut.out, path.basename(fileOut.out), caption);
    if (statusMsg) await editHtml(chatId, statusMsg, escapeHtml(caption));
    return;
  }
  await finish(r.ok
    ? `${escapeHtml(sk.name)}: ${escapeHtml(r.output || JSON.stringify(r))}`
    : `مهارت «${escapeHtml(sk.name)}» خطا داد: ${escapeHtml(r.error || '')}`,
  // v6.4: the /cleanup list message carries its own delete buttons —
  // one per listed item + «حذف همه» — plus Back (the list is a view,
  // so Back must be there). Any other skill keeps no keyboard.
  sk.name === 'cleanup-files' && r.ok && r.kind === 'cleanup-list' && Array.isArray(r.items) && r.items.length
    ? cleanupListKeyboard(r.items)
    : undefined);
}

async function handleTrigger(hit) {
  const msg = hit.msg;
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  const isPrivate = msg.chat.type === 'private';
  const text = hit.text || '';

  // Files first: the document handler runs BEFORE any text handling.
  if (hit.isFile) {
    if (!isPrivate && !hit.isOwner) {
      if (hit.granted === 'expired') {
        await sendHtml(chatId, { text: UI_TEXT.groupGrantExpired });
        return;
      }
      const scope = requestScope(text, null, true);
      if (!hit.granted || !hit.granted.includes(scope)) {
        await sendHtml(chatId, { text: UI_TEXT.groupGrantOnly((hit.granted || []).map((x) => SCOPE_LABELS[x]).join('، ') || 'هیچ') });
        return;
      }
    }
    await handleFileMessage(msg, text);
    return;
  }

  const cleanText = stripNameCall(stripMention(text));
  if (!cleanText) {
    // Bare name-call with no question: short clarification, not silence.
    if (!isPrivate && isNameCall(text) && !isMentioned(text) && !isReplyToBot(msg)) {
      await sendHtml(chatId, { text: UI_TEXT.groupClarify, reply_to_message_id: msg.message_id });
    }
    return; // bare mention with nothing to answer
  }

  // v4.1 — a slash command cancels every pending prompt FIRST, so no
  // pending question can swallow it (see clearPendingPrompts).
  if (cleanText.startsWith('/')) clearPendingPrompts(userId);

  // Approval-card Edit: the next message replaces the pending detail.
  if (awaitingEdit.has(userId) && !cleanText.startsWith('/')) {
    const pid = awaitingEdit.get(userId);
    awaitingEdit.delete(userId);
    const p = pendingActions.get(pid);
    if (p) {
      p.detail = cleanText.slice(0, 500);
      await editHtml(p.chatId, p.messageId, confirmTextFor(p.kind, p.detail), confirmKeyboard(pid));
    }
    return;
  }

  // SRT sync: the next message is the shift amount in seconds.
  if (awaitingSync.has(userId)) {
    const m = cleanText.trim().match(/^([+-]?\d+(?:\.\d+)?)$/);
    if (m) {
      const file = awaitingSync.get(userId);
      awaitingSync.delete(userId);
      await applySrtShift(userId, chatId, file, Number(m[1]));
      return;
    }
    awaitingSync.delete(userId);
    // Not a number: fall through to normal handling.
  }

  // Login flow: the next message is a credential — it must NEVER
  // reach the AI, the history, or the memory file. Checked first.
  // A command (e.g. /cancel) cancels the login flow instead.
  if (awaitingLogin.has(userId)) {
    if (cleanText.startsWith('/')) {
      const st = awaitingLogin.get(userId);
      awaitingLogin.delete(userId);
      if (st.session) { try { await st.session.close(); } catch { /* ignore */ } }
    } else {
      await handleLoginStep(msg, cleanText);
      return;
    }
  }

  // v4 — userbot login flow: the next message is a phone / SMS code /
  // 2FA password — it must NEVER reach the AI, the history, or memory.
  // A command (e.g. /cancel) cancels the flow instead.
  if (awaitingUserbotLogin.has(userId)) {
    if (cleanText.startsWith('/')) {
      awaitingUserbotLogin.delete(userId);
    } else {
      await handleUserbotLoginStep(msg, cleanText);
      return;
    }
  }

  // v4 — weather button asked for a city: the next message IS the city.
  if (awaitingWeatherCity.has(userId)) {
    awaitingWeatherCity.delete(userId);
    await handleLiveWeather(chatId, userId, cleanText);
    return;
  }

  // v4 — currency button asked for a currency: the next message IS it.
  if (awaitingCurrency.has(userId)) {
    awaitingCurrency.delete(userId);
    await handleLiveCurrency(chatId, userId, cleanText);
    return;
  }

  // Browser URL waiting: the next message is the page address.
  if (awaitingBrowserUrl.has(userId)) {
    awaitingBrowserUrl.delete(userId);
    await startBrowserSession(chatId, userId, cleanText);
    return;
  }

  // Browser session active: free-text instructions go to the browser.
  if (browserSessions.has(userId) && !cleanText.startsWith('/')) {
    await browserStep(chatId, userId, cleanText);
    return;
  }

  // Batch K port — a tapped skill waits for the next message: that
  // message IS the skill's input (Vega mode activation). Runs with a
  // live Thinking status edited in place. A slash command cancels it
  // (clearPendingPrompts, above).
  if (pendingSkill.has(userId) && !cleanText.startsWith('/')) {
    const sk = pendingSkill.get(userId);
    pendingSkill.delete(userId);
    await runSkillWithStatus(chatId, userId, sk, cleanText);
    return;
  }

  // v6.1 — build/file requests NEVER reach a bare AI answer. The
  // router sends them to real tool paths instead, in this order:
  // (2a) approval consumes a live build proposal and builds at once
  // — no second confirmation round, ever; (2b) "send the file" sends
  // the last game, or builds it now and then sends it; (2c) an
  // explicit build request gets a REAL proposal (never AI prose);
  // (2d) a change request edits the last game file directly.
  if (!cleanText.startsWith('/')) {
    if (buttons.isApprovalText(cleanText)) {
      const p = [...pendingActions.values()].find((x) => x.userId === userId
        && (x.kind === 'game-build' || x.kind === 'site-build' || x.kind === 'doc-build'));
      if (p) {
        pendingActions.delete(p.id);
        await executeProposalBuild(p);
        return;
      }
      // A typed "تایید" also consumes a pending skill-confirm card
      // (temp-approval gate) — one approval = one run.
      // secret-store is deliberately NOT here: a credential is stored
      // only by tapping the card button, never by typed text.
      const sp = [...pendingActions.values()].find((x) => x.userId === userId && x.kind === 'skill-confirm');
      if (sp) {
        pendingActions.delete(sp.id);
        await executeConfirmedSkill(sp);
        return;
      }
    }
    if (buttons.isSendFileText(cleanText)) {
      await handleSendGameFile(msg, cleanText);
      return;
    }
    const buildReq = detectExplicitBuild(cleanText);
    if (buildReq && ![...pendingActions.values()].some((x) => x.userId === userId
      && (x.kind === 'game-build' || x.kind === 'site-build' || x.kind === 'doc-build'))) {
      await sendBuildProposal(msg, buildReq);
      return;
    }
    if (lastGame.has(userId) && isGameChangeRequest(cleanText)) {
      await handleGameChange(msg, cleanText);
      return;
    }
  }

  // Group owner grant / revoke by replying to someone's message.
  // v6.1: sits ABOVE the free-text matchers on purpose. An explicit
  // owner grant/revoke by reply must win over fuzzy tool matching —
  // proven 2026-12-01: jellykit.parseJellykitRequest matches "هش"
  // inside "بهش" and swallowed the grant as a hash-generator
  // request, so the grant never landed (local-test: 6 grant FAILs).
  if (!isPrivate && hit.isOwner && msg.reply_to_message && msg.reply_to_message.from) {
    if (/دسترسی بده/.test(cleanText)) {
      const target = msg.reply_to_message.from;
      if (NEVER_GRANTABLE_WORDS.some((w) => cleanText.includes(w))) {
        await sendHtml(chatId, { text: 'این کار فقط مالک است؛ دسترسی به آن داده نمی‌شود.' });
        return;
      }
      const scopes = parseGrantScopes(cleanText);
      if (!scopes.length) {
        await sendHtml(chatId, { text: 'کدام کار را بدهم؟ مثلاً «فقط ترجمه» یا «فقط زیرنویس».' });
        return;
      }
      if (!persistentMemory.grants) persistentMemory.grants = {};
      persistentMemory.grants[grantKey(chatId, target.id)] = { scopes, until: Date.now() + parseDurationMs(cleanText) };
      savePersistentMemory();
      const who = target.first_name || target.username || target.id;
      await sendHtml(chatId, { text: `دسترسی ${scopes.map((x) => SCOPE_LABELS[x]).join('، ')} به ${escapeHtml(String(who))} داده شد.` });
      return;
    }
    if (/دسترسی رو بگیر|لغو دسترسی/.test(cleanText)) {
      const target = msg.reply_to_message.from;
      const key = grantKey(chatId, target.id);
      if (persistentMemory.grants && persistentMemory.grants[key]) {
        delete persistentMemory.grants[key];
        savePersistentMemory();
      }
      const who = target.first_name || target.username || target.id;
      await sendHtml(chatId, { text: `دسترسی ${escapeHtml(String(who))} لغو شد.` });
      return;
    }
  }

  // Purchase gate: any purchase / paid key / money-spending needs the
  // user's explicit yes first, with the exact amount/service shown.
  // The bot prepares the confirm card; nothing is bought here.
  if (/^(خرید|بخر|پرداخت)/.test(cleanText) || /بخرم|خرید کن|پرداخت کن/.test(cleanText)) {
    if (browse.isAbuseRequest(cleanText)) {
      await sendHtml(chatId, { text: UI_TEXT.abuseRefusal, reply_to_message_id: msg.message_id });
      return;
    }
    await createConfirm(msg, 'purchase', cleanText, { amount: cleanText, service: cleanText });
    return;
  }

  // v3 live routing (freshness rule): a live question goes to a live
  // tool BEFORE the model answers — never from model memory.
  // Group scope applies here too (same check as below for chat).
  if (!isPrivate && !hit.isOwner) {
    if (hit.granted === 'expired') {
      await sendHtml(chatId, { text: UI_TEXT.groupGrantExpired });
      return;
    }
    const liveScope = requestScope(cleanText, null, false);
    if (!hit.granted || !hit.granted.includes(liveScope)) {
      await sendHtml(chatId, { text: UI_TEXT.groupGrantOnly((hit.granted || []).map((x) => SCOPE_LABELS[x]).join('، ') || 'هیچ') });
      return;
    }
  }
  const liveIntent = live.classifyLiveIntent(cleanText);
  if (liveIntent) {
    if (liveIntent.kind === 'dollar') { await handleLiveDollar(chatId, userId); return; }
    if (liveIntent.kind === 'gold') { await handleLiveGold(chatId, userId); return; }
    if (liveIntent.kind === 'weather') { await handleLiveWeather(chatId, userId, liveIntent.city || 'تهران'); return; }
    if (liveIntent.kind === 'news') { await handleLiveNews(chatId, userId, liveIntent.topic || 'ایران'); return; }
    if (liveIntent.kind === 'search') { await handleLiveSearch(chatId, userId, liveIntent.query); return; }
  }

  // v3 knowledge routing: explicit topic requests go to the real tools.
  if (/^باز کن\s+https?:\/\//.test(cleanText) || /^باز کن\s+\S+\.\S+/.test(cleanText)) {
    await startBrowserSession(chatId, userId, cleanText.replace(/^باز کن\s+/, ''));
    return;
  }
  if (/^متن صفحه\s+https?:\/\//.test(cleanText) || /^متن\s+https?:\/\//.test(cleanText)) {
    await handleReadPageCommand(chatId, userId, cleanText.replace(/^متن( صفحه)?\s+/, ''));
    return;
  }
  if (/^وارد شو\s+/.test(cleanText)) {
    await startLoginFlow(chatId, userId, cleanText.replace(/^وارد شو\s+/, ''));
    return;
  }
  if (/^(پخش کن|پخش)\s+/.test(cleanText) && !isPrivate) {
    await handleStreamCommand(chatId, userId, cleanText.replace(/^(پخش کن|پخش)\s+/, ''), msg);
    return;
  }
  if (/^(آرکایو|arxiv)\s+/i.test(cleanText)) {
    await handleArxivCommand(chatId, userId, cleanText.replace(/^(آرکایو|arxiv)\s+/i, ''));
    return;
  }
  if (/^(پاب‌مد|pubmed)\s+/i.test(cleanText)) {
    await handlePubMedCommand(chatId, userId, cleanText.replace(/^(پاب‌مد|pubmed)\s+/i, ''));
    return;
  }
  if (/^(مقاله|پژوهش|کتاب)\s+/.test(cleanText) || /مقاله.*(پیدا|بگرد|جست‌وجو)/.test(cleanText)) {
    await handleResearch(chatId, userId, cleanText.replace(/^(مقاله|پژوهش|کتاب)\s+/, '').replace(/مقاله.*(پیدا|بگرد|جست‌وجو)\s*/, ''));
    return;
  }
  if (/^دارو\s+/.test(cleanText) || /داروی\s+\S+/.test(cleanText)) {
    const name = cleanText.replace(/^دارو\s+/, '').replace(/داروی\s+/, '').split(/\s+/)[0];
    await handleDrug(chatId, userId, name);
    return;
  }
  if (/^فیلم\s+/.test(cleanText) || /^سریال\s+/.test(cleanText) || /ترند امروز/.test(cleanText)) {
    await handleMovie(chatId, userId, cleanText.replace(/^(فیلم|سریال)\s+/, ''));
    return;
  }
  if (/^نتیجه.*(زنده|امروز)/.test(cleanText) || /^جدول\s+/.test(cleanText)) {
    await handleScores(chatId, userId, '');
    return;
  }
  if (/^رادیو\s+/.test(cleanText)) {
    await handleRadio(chatId, userId, cleanText.replace(/^رادیو\s+/, ''));
    return;
  }
  if (/^(آهنگ|موزیک)\s+/.test(cleanText)) {
    await handleMusic(chatId, userId, cleanText.replace(/^(آهنگ|موزیک)\s+/, ''));
    return;
  }
  // Full-file request for a song, wherever «آهنگ/موزیک» sits in the text:
  // must reach the plain refusal, never the model.
  if (/فایل کامل/.test(cleanText) && /(آهنگ|موزیک|موسیقی)/.test(cleanText)) {
    await handleMusic(chatId, userId, cleanText);
    return;
  }
  // v6.1: free-text build requests ("بازی بساز", "سایت بساز", "سند
  // بساز", "یه backgammon درست کن") are intercepted by the router
  // (2c) and get a REAL proposal first — they never build
  // immediately here. Only the /game, /site, /doc slash commands
  // build at once (handleGameCommand etc.).
  if (/بات بساز|بات تلگرام بساز/.test(cleanText)) {
    const name = cleanText.replace(/.*بات( تلگرام)? بساز\s*/, '').split(/\s+/)[0] || 'my-bot';
    await handleBotCommand(chatId, userId, name);
    return;
  }
  // (doc free-text builds are intercepted by the router (2c) too —
  // see the note above; only /doc builds at once.)
  // v3 daily tools (wired modules — reminders, notes, watchers, watchlist,
  // dates, places, downloads, images, TTS, ApiTap, whois).
  if (/^(یادآوری|یادم بنداز)\s+([\d۰-۹]+)\s+([\s\S]+)$/.test(cleanText)) {
    const m = cleanText.match(/^(?:یادآوری|یادم بنداز)\s+([\d۰-۹]+)\s+([\s\S]+)$/);
    await handleRemindCommand(chatId, userId, `${m[1]} ${m[2]}`);
    return;
  }
  if (/^یادآوری‌های? من/.test(cleanText)) {
    await handleRemindersCommand(chatId, userId);
    return;
  }
  if (/^یادداشت\s+/.test(cleanText)) {
    await handleNoteCommand(chatId, userId, cleanText.replace(/^یادداشت\s+/, ''));
    return;
  }
  if (/^یادداشت‌ها/.test(cleanText)) {
    await handleNotesCommand(chatId, userId);
    return;
  }
  if (/^دیده‌بان\s+https?:\/\//.test(cleanText)) {
    await handleWatchCommand(chatId, userId, cleanText.replace(/^دیده‌بان\s+/, ''));
    return;
  }
  if (/^دیده‌بان‌های? من/.test(cleanText)) {
    await handleWatchersCommand(chatId, userId);
    return;
  }
  if (/^(واش‌لیست|فهرست تماشا)\b/.test(cleanText)) {
    await handleWatchlistCommand(chatId, userId, cleanText.replace(/^(واش‌لیست|فهرست تماشا)\s*/, ''));
    return;
  }
  if (/^(تاریخ امروز|امروز چه روزی|تاریخ)\b/.test(cleanText)) {
    await handleDateCommand(chatId, userId, '');
    return;
  }
  if (/^(کجاست|آدرس|مکان)\s+/.test(cleanText)) {
    await handlePlaceCommand(chatId, userId, cleanText.replace(/^(کجاست|آدرس|مکان)\s+/, ''));
    return;
  }
  if (/^دانلود\s+https?:\/\//.test(cleanText)) {
    await handleDownloadCommand(chatId, userId, cleanText.replace(/^دانلود\s+/, ''));
    return;
  }
  if (/^(عکس بساز|تصویر بساز)\s+/.test(cleanText)) {
    await handleImageCommand(chatId, userId, cleanText.replace(/^(عکس بساز|تصویر بساز)\s+/, ''));
    return;
  }
  if (/^کارت نقل‌قول\s+/.test(cleanText)) {
    const text = cleanText.replace(/^کارت نقل‌قول\s+/, '').trim();
    const outPath = path.join(os.tmpdir(), `mini-hermes-quote-${Date.now()}.png`);
    const r = await media.quoteCard(text, outPath);
    if (!r.ok) { await sendHtml(chatId, { text: `کارت ساخته نشد: ${escapeHtml(r.error || '')}` }); return; }
    await sendTelegramFile('sendPhoto', chatId, outPath, 'quote.png', `کارت نقل‌قول ساخته شد: «${escapeHtml(text)}» — ${r.verified ? r.verified.bytes : ''} بایت.`);
    try { fs.unlinkSync(outPath); } catch { /* ignore */ }
    return;
  }
  if (/^دیوکانتنر بساز/.test(cleanText)) {
    await handleConfigCommand(chatId, userId, `devcontainer ${cleanText.replace(/^دیوکانتنر بساز\s*/, '')}`);
    return;
  }
  if (/^قالب env/.test(cleanText)) {
    await handleConfigCommand(chatId, userId, 'env');
    return;
  }
  if (/^ورک‌فلو بساز/.test(cleanText)) {
    await handleConfigCommand(chatId, userId, `workflow ${cleanText.replace(/^ورک‌فلو بساز\s*/, '')}`);
    return;
  }
  if (/^(بخوان|تلفظ کن)\s+/.test(cleanText)) {
    await handleSpeakCommand(chatId, userId, cleanText.replace(/^(بخوان|تلفظ کن)\s+/, ''));
    return;
  }
  if (/^اپی‌تپ\s+/.test(cleanText)) {
    await handleApitapCommand(chatId, userId, cleanText.replace(/^اپی‌تپ\s+/, ''));
    return;
  }
  if (/^دامنه\s+\S+/.test(cleanText)) {
    await handleWhoisCommand(chatId, userId, cleanText.replace(/^دامنه\s+/, ''));
    return;
  }

  // v4 SMART MODE: free text anywhere must be understood and acted on.
  // These run BEFORE the AI fallback so a real tool answers, never a guess.
  // Slash commands are NOT free text — they have their own handlers
  // (handleLocalCommand below); intercepting one here would hijack it
  // (proven: /stream was stolen by parseStreamRequest's /stream/ match).
  if (!cleanText.startsWith('/')) {
    // (a) Bare city name -> weather.
    if (await tryBareCityWeather(chatId, userId, cleanText)) return;
    // (b) Stream request (intent + optional link).
    const streamReq = streamMod.parseStreamRequest(cleanText);
    if (streamReq) { await handleFreeTextStream(chatId, userId, streamReq, msg); return; }
    // (b2) v4.1 — a bare rtmps:// key (no intent words) is still a
    // stream request: it must never fall through to the AI, which
    // hallucinates on bare links (proven 2026-12-01: "دعوتت دارم").
    // v6.4 — a bare media-file link is one too. The rtmps key may
    // already be pending from an earlier message (the bot asked for
    // the file link), and handleFreeTextStream completes that pair;
    // without this the link fell through to JellyKit, which misread
    // the URL as a unit conversion (proven 2026-12-02 03:34: a .mkv
    // link alone got "واحد ... را نمی‌شناسم"). With no key pending,
    // handleFreeTextStream asks for the key (DM) or uses the userbot
    // path (group) — a bare media link never reaches the AI or
    // JellyKit either way.
    const scanned = scanStreamUrls(cleanText);
    if (scanned.rtmpUrl || scanned.mediaUrl) {
      await handleFreeTextStream(chatId, userId, { intent: true, url: scanned.mediaUrl, mediaUrl: scanned.mediaUrl, rtmpUrl: scanned.rtmpUrl, kind: scanned.kind }, msg);
      return;
    }
    // (c) Price question about a non-dollar currency.
    if (/قیمت|چنده|چقدره|نرخ/.test(cleanText)) {
      const curWord = cleanText.split(/\s+/).map((w) => currency.resolveCurrency(w.replace(/[؟?.,!]+$/g, ''))).find(Boolean)
        || currency.resolveCurrency(cleanText);
      if (curWord) { await handleLiveCurrency(chatId, userId, cleanText); return; }
    }
    // (d) v6 — in-chat install request ("تلتون نصب کن",
    // "yt-dlp رو نصب کن"): a real install + verify, never a
    // chat-only promise. DM or owner only — a granted group user
    // must not trigger apt/pip in the box.
    if (isPrivate || hit.isOwner) {
      const installReq = installer.parseInstallRequest(cleanText);
      if (installReq) {
        const r = await installer.installTool(installReq);
        await sendHtml(chatId, { text: installer.installResultText(r), reply_to_message_id: msg.message_id });
        return;
      }
    }
    // (e) v6.2 — JellyKit tool request ("عکس رو به webp تبدیل کن",
    // "هش sha256 این متن رو بده", "۵ کیلومتر به متر چنده؟"): a real
    // tool run, never a chat-only promise. File tools use the DM
    // working file (lastFile) or the replied-to message; text tools use
    // the replied-to text first, then the remainder of the message.
    const jkReq = jellykit.parseJellykitRequest(cleanText);
    if (jkReq) {
      const jkTool = jellykit.TOOLS[jkReq.tool];
      const jkIsFileTool = jkTool && jkTool.kind === 'file';
      if (jkIsFileTool && !isPrivate && !hit.isOwner) {
        await sendHtml(chatId, { text: 'این کار با فایل در گروه انجام نمی‌شود؛ در دایرکت بگو.', reply_to_message_id: msg.message_id });
        return;
      }
      const jkRepliedText = msg.reply_to_message && msg.reply_to_message.text ? msg.reply_to_message.text : '';
      const jkLastFile = lastFile.get(userId);
      const jkArgs = { ...jkReq.args };
      if (!jkArgs.text && jkRepliedText) jkArgs.text = jkRepliedText;
      if (!jkArgs.file && jkLastFile) jkArgs.file = jkLastFile.path;
      if (jkIsFileTool && !jkArgs.file) {
        await sendHtml(chatId, { text: 'برای «' + jkTool.labelFa + '» اول فایل را بفرست، بعد همین دستور را بگو.', reply_to_message_id: msg.message_id });
        return;
      }
      const jkResult = await jellykit.runJellykitTool(jkReq.tool, jkArgs, { userId, chatId });
      if (!jkResult.ok) {
        await sendHtml(chatId, { text: jkResult.notWired ? jkResult.error : 'جلی‌کیت: ' + (jkResult.error || 'انجام نشد.'), reply_to_message_id: msg.message_id });
        return;
      }
      if (jkResult.kind === 'file' && jkResult.out) {
        await sendTelegramFile('sendDocument', chatId, jkResult.out, path.basename(jkResult.out), jkResult.detailFa || undefined);
      } else {
        await sendHtml(chatId, { text: jkResult.output || jkResult.detailFa || 'انجام شد.', reply_to_message_id: msg.message_id });
      }
      return;
    }
  }

  // Guided intake value: if he is mid-/addkey flow in a private chat
  // and this is not a command, the text IS the credential value.
  // It is never stored on sight — proposeStore holds it transiently
  // (5 min) and the تایید/لغو card decides.
  if (isPrivate && cleanText && !cleanText.startsWith('/')) {
    const intake = dmCredentials.pendingIntake(userId);
    if (intake) {
      const prop = dmCredentials.proposeStore({
        userId, label: intake.label, value: cleanText,
        kind: intake.kind, isPrivate: true, isAllowed: true,
      });
      dmCredentials.cancelIntake(userId);
      if (!prop.ok) {
        await sendHtml(chatId, { text: prop.error || 'نشد.' });
        return;
      }
      await createConfirm(msg, 'secret-store', prop.label, { label: prop.label });
      return;
    }
  }

  // Secrets never reach the AI or the memory: stored / returned locally.
  const secretParsed = dmCredentials.parseSecretMessage(cleanText);
  if (secretParsed) {
    await handleSecretMessage(msg, secretParsed);
    return;
  }


  // HARD ROUTER RULE: any message starting with "/" is a command and
  // NEVER reaches the AI chat. Known command -> its real handler.
  // Unknown command -> a deterministic Persian reply with the real
  // command list + menu buttons. No fall-through to the AI, ever.
  const cmd = parseCommand(cleanText);
  if (cmd) {
    if (!isPrivate && !hit.isOwner) {
      if (hit.granted === 'expired') {
        await sendHtml(chatId, { text: UI_TEXT.groupGrantExpired });
        return;
      }
      const scope = requestScope(cleanText, cmd.name, false);
      if (!hit.granted || !hit.granted.includes(scope)) {
        await sendHtml(chatId, { text: UI_TEXT.groupGrantOnly((hit.granted || []).map((x) => SCOPE_LABELS[x]).join('، ') || 'هیچ') });
        return;
      }
    }
    const handled = await handleLocalCommand(msg, cmd.name, cmd.args);
    if (!handled) {
      await sendHtml(chatId, {
        text: unknownCommandText(cmd.name),
        reply_markup: mainMenuKeyboard(),
        reply_to_message_id: msg.message_id,
      });
    }
    return;
  }

  // Group scope check for granted users (chat requests).
  if (!isPrivate && !hit.isOwner) {
    if (hit.granted === 'expired') {
      await sendHtml(chatId, { text: UI_TEXT.groupGrantExpired });
      return;
    }
    const scope = requestScope(cleanText, null, false);
    if (!hit.granted || !hit.granted.includes(scope)) {
      await sendHtml(chatId, { text: UI_TEXT.groupGrantOnly((hit.granted || []).map((x) => SCOPE_LABELS[x]).join('، ') || 'هیچ') });
      return;
    }
  }

  // Identity: the owner is Alireza — a real answer, never a joke.
  if (/من کی\s*(ست)?\s*ا?م|من کی هستم|who am i/i.test(cleanText)) {
    await sendHtml(chatId, { text: userId === OWNER_ID ? UI_TEXT.whoAmI : UI_TEXT.whoAmIOther, reply_to_message_id: msg.message_id });
    return;
  }
  if (/تو کی هستی|تو کی(ست)?ی|who are you/i.test(cleanText)) {
    await sendHtml(chatId, { text: UI_TEXT.whoAreYou, reply_to_message_id: msg.message_id });
    return;
  }

  // DM working file: the next message with a file-task keyword applies
  // to the last file received — no reply needed in DM.
  if (isPrivate && looksLikeFileInstruction(cleanText)) {
    const f = lastFile.get(userId);
    if (f) {
      try {
        await analyseFile(userId, chatId, f, cleanText);
      } catch (err) {
        console.log('[mini-hermes] working-file analyse failed:', err.message);
        await sendHtml(chatId, { text: `خواندن فایل نشد: ${escapeHtml(err.message)}` });
      }
      return;
    }
  }

  // Group name-call with no clear question: short clarification.
  if (!isPrivate && isNameCall(text) && !isMentioned(text) && !isReplyToBot(msg)) {
    if (cleanText.length < 3 || /^(سلام|سلامم|هی|هلو|درود)$/.test(cleanText)) {
      await sendHtml(chatId, { text: UI_TEXT.groupClarify, reply_to_message_id: msg.message_id });
      return;
    }
  }

  // v6.1 — a follow-up refining the last movie search ("مال سال ۱۳۵۶",
  // "ایرانیه"، "اون") refines the STORED results, never a fresh search
  // and never the bare "I don't understand" from the model.
  if (await applyMovieRefinement(chatId, userId, cleanText)) return;

  // Chat: grounded in real capabilities + memory, structured, short.
  lastUserText.set(userId, cleanText);
  // v6.4 speed fix: send only the last CHAT_HISTORY_TURNS turns to
  // the model — historyFor() stores 30, the model sees 6.
  const history = historyFor(chatId, userId).slice(-CHAT_HISTORY_TURNS * 2);
  // v4: the AI is only told about skills that REALLY run (wired ones);
  // a missing skill must never be offered as if it worked.
  const wiredNames = new Set(skillsMod.listSkills().skills.filter((s) => s.status === 'wired').map((s) => s.name));
  const matched = matchSkills(cleanText).filter((n) => wiredNames.has(n));
  const groupCtx = !isPrivate ? (groupContext.get(chatId) || []) : [];
  const replied = msg.reply_to_message && msg.reply_to_message.text ? msg.reply_to_message.text.slice(0, 500) : '';
  const system = SYSTEM_PROMPT + '\n' + liveFactsText()
    + (matched.length ? `\nمهارت‌های مرتبط: ${matched.join('، ')}` : '')
    + (groupCtx.length ? `\nگفت‌وگوی گروه (آخرین پیام‌ها):\n${groupCtx.map((g) => `${g.user}: ${g.text}`).join('\n')}` : '')
    + (replied ? `\nپیام ریپلای‌شده: ${replied}` : '');
  const messages = [
    { role: 'system', content: system },
    ...history,
    { role: 'user', content: cleanText },
  ];
  const answer = await aiStreamAnswer(chatId, userId, messages, userModel(userId), { replyTo: msg.message_id, editMessageId: hit.editMessageId || undefined });
  if (answer) {
    lastAiAnswer.set(userId, answer);
    pushTurn(chatId, userId, cleanText, answer);
  }
}

// ---------------------------------------------------------------------------
// Long polling (getUpdates). No inbound HTTP, no webhook: Telegram can only
// deliver to a webhook OR to polling, never both — so on startup we clear
// any webhook left over from the old webhook version, then poll forever.
// ---------------------------------------------------------------------------

const seenUpdates = new Set();
function isDuplicate(updateId) {
  if (seenUpdates.has(updateId)) return true;
  seenUpdates.add(updateId);
  if (seenUpdates.size > 200) seenUpdates.delete(seenUpdates.values().next().value);
  return false;
}

let polling = true;
let offset = 0;

async function pollOnce() {
  const updates = await tg('getUpdates', {
    offset,
    timeout: POLL_TIMEOUT,
    allowed_updates: ['message', 'callback_query', 'inline_query'],
  });
  for (const update of updates || []) {
    if (typeof update.update_id !== 'number') continue;
    offset = update.update_id + 1;
    if (isDuplicate(update.update_id)) continue;
    if (update.callback_query) {
      handleCallbackQuery(update.callback_query).catch((err) =>
        console.log('[mini-hermes] callback error:', err.message),
      );
      continue;
    }
    if (update.inline_query) {
      handleInlineQuery(update.inline_query).catch((err) =>
        console.log('[mini-hermes] inline error:', err.message),
      );
      continue;
    }
    const hit = shouldRespond(update);
    if (hit) {
      handleTrigger(hit).catch((err) =>
        console.log('[mini-hermes] handler error:', err.message),
      );
    }
  }
}

async function pollLoop() {
  while (polling) {
    try {
      await pollOnce();
    } catch (err) {
      console.log('[mini-hermes] poll error, retrying:', err.message);
      await sleep(2000);
    }
  }
}

function shutdown() {
  quota.closeSession(); // flush the last minutes into usage.json
  if (streamDaemon) { try { streamDaemon.stop(); } catch { /* ignore */ } } // v5: stop the stream daemon
  if (!polling) return;
  polling = false;
  console.log('[mini-hermes] stopping…');
  setTimeout(() => process.exit(0), 1000);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

(async () => {
  mocks.warnStrayMockVars(); // v5: loud warning when a mock var is set without the test flag
  console.log(`[mini-hermes] skills: ${SKILLS.count} files, tools: ${JSON.stringify(TOOLS)}, memory file: ${MEMORY_FILE}`);
  await initIdentity();
  if (BOT_TOKEN) {
    try {
      await tg('deleteWebhook', { drop_pending_updates: true });
      console.log('[mini-hermes] webhook cleared (polling mode)');
    } catch (err) {
      console.log('[mini-hermes] deleteWebhook failed, continuing anyway:', err.message);
    }
  }
  // v6.1: readiness once at startup — one line listing missing ids
  // (never values). Runs in the background; polling does not wait.
  getReadiness().then((r) => {
    console.log(`[mini-hermes] readiness: ${r.ok ? 'all ready' : `missing: ${r.missing.join(', ')}`}`);
  }).catch((e) => console.log('[mini-hermes] readiness check failed:', e.message));
  // v6.4 JUDGMENT: live disk guard — the Altare lesson. Ticks hourly
  // (unref'd); warns the owner in DM only when the level worsens
  // (warn <10 GB, critical <8 GB floor) or recovers to ok. Never spams.
  selftest.startDiskGuard(3600000, (status) => {
    sendHtml(OWNER_ID, { text: `<b>⚠ نگهبان دیسک:</b>\n${escapeHtml(status.message || '')}` }).catch((e) => console.log('[mini-hermes] disk guard warn failed:', e.message));
  });
  console.log(`[mini-hermes] polling started (getUpdates, long polling, timeout ${POLL_TIMEOUT}s)`);
  // v5: probe the brain BEFORE serving — up to 60 s; polling starts after,
  // so messages sent during the probe queue on Telegram and are not lost.
  try { await probeModels(); } catch (err) { console.log('[mini-hermes] model probe crashed:', err.message); }
  // v6.4: probe the fallback lanes too (TokenRouter first) — best-effort,
  // never blocks serving; /status shows the live fallback via modelProbeLine().
  try { await probeFallbackLanes(); } catch (err) { console.log('[mini-hermes] fallback probe crashed:', err.message); }
  // v6.1: if the startup probe found NO live model, keep re-probing in
  // the background (every 5 min) until one answers — the next AI call
  // then uses a live primary instead of hanging on dead lanes. The
  // loop stops itself the moment a primary is found.
  if (!MODEL_PROBE.primary) {
    const reprobeTimer = setInterval(() => {
      probeModels().then(() => {
        if (MODEL_PROBE.primary) {
          clearInterval(reprobeTimer);
          console.log(`[mini-hermes] background re-probe found a live model: ${MODEL_PROBE.primary}`);
        }
      }).catch((e) => console.log('[mini-hermes] background re-probe failed:', e.message));
    }, 5 * 60 * 1000);
    reprobeTimer.unref();
  }
  // v5: re-probe every 6 h — model overload moves during the day and a
  // boot-time verdict goes stale. Never per message. The fallback lanes
  // re-probe on the same tick (v6.4).
  setInterval(() => { probeModels().catch((e) => console.log('[mini-hermes] scheduled re-probe failed:', e.message)); probeFallbackLanes().catch((e) => console.log('[mini-hermes] scheduled fallback re-probe failed:', e.message)); }, 6 * 60 * 60 * 1000).unref();
  quota.startSession();
  setInterval(() => quota.heartbeat(), quota.HEARTBEAT_MS).unref();
  // Re-arm reminders + watchers saved from the previous run (they only
  // fire while this process is awake — the codespace sleeps otherwise).
  try {
    const rearmed = scheduler.rearmAll();
    console.log(`[mini-hermes] scheduler re-armed: ${rearmed.reminders} reminders, ${rearmed.watchers} watchers`);
  } catch (err) {
    console.log('[mini-hermes] scheduler re-arm failed:', err.message);
  }
  await startStreamDaemonIfReady(); // v5: supervised `stream.py --serve` when Telethon + session exist
  await pollLoop();
})();
