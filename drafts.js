// drafts.js — Mini-Hermes v6 draft-first workflow.
//
// The behavioural contract, as a real function: NOTHING is built or
// sent before a draft exists and is approved. A draft is created
// (understand + plan + files + test + risks), shown for review, and
// only then approved (build/send) or rejected or edited. State lives
// in drafts.local.json (DRAFTS_FILE), 0600, same pattern as watchlist.
// Sending happens only on approve, through an injected send function
// (or the Telegram client when kind === 'telegram' and a chat id is
// given) — approve() never silently builds without the draft.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const STORE_FILE = process.env.DRAFTS_FILE || path.join(__dirname, 'drafts.local.json');

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object' && Array.isArray(j.drafts)) return j;
  } catch { /* start empty */ }
  return { drafts: [] };
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] drafts save failed:', err.message); }
}

function createDraft(userId, draft) {
  const d = draft || {};
  const summary = String(d.summary || d.request || d.title || '').trim();
  const plan = String(d.plan || d.text || '').trim();
  if (!summary && !plan) return { ok: false, error: 'پیش‌نویس خالی است — اول بگو چه می‌خواهی (خلاصه) و نقشه‌اش چیست.' };
  const data = load();
  const item = {
    id: `d${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    userId, status: 'draft',
    summary: summary.slice(0, 500),
    plan: plan.slice(0, 4000),
    files: Array.isArray(d.files) ? d.files.slice(0, 20).map((f) => String(f).slice(0, 200)) : [],
    test: String(d.test || '').slice(0, 500),
    risks: String(d.risks || '').slice(0, 500),
    kind: String(d.kind || 'build').slice(0, 50),
    target: String(d.target || '').slice(0, 200),
    createdAt: new Date().toISOString(),
    history: [{ at: new Date().toISOString(), event: 'created' }],
  };
  data.drafts.push(item);
  save(data);
  return { ok: true, draft: item, note: 'پیش‌نویس ساخته شد و منتظر تایید توست — قبل از تایید هیچ کاری انجام نمی‌شود.' };
}

function listDrafts(userId, status) {
  const data = load();
  let list = data.drafts.filter((d) => d.userId === userId);
  if (status) list = list.filter((d) => d.status === status);
  return { ok: true, drafts: list };
}

function getDraft(userId, id) {
  const data = load();
  const d = data.drafts.find((x) => x.id === id && x.userId === userId);
  if (!d) return { ok: false, error: `پیش‌نویس «${id}» پیدا نشد.` };
  return { ok: true, draft: d };
}

function editDraft(userId, id, patch) {
  const data = load();
  const d = data.drafts.find((x) => x.id === id && x.userId === userId);
  if (!d) return { ok: false, error: `پیش‌نویس «${id}» پیدا نشد.` };
  if (d.status !== 'draft') return { ok: false, error: `پیش‌نویس «${id}» دیگر قابل ویرایش نیست (وضعیت: ${d.status}) — اول یک پیش‌نویس تازه بساز.` };
  for (const k of ['summary', 'plan', 'test', 'risks', 'kind', 'target']) {
    if (typeof patch[k] === 'string') d[k] = patch[k].slice(0, k === 'plan' ? 4000 : 500);
  }
  if (Array.isArray(patch.files)) d.files = patch.files.slice(0, 20).map((f) => String(f).slice(0, 200));
  d.history.push({ at: new Date().toISOString(), event: 'edited' });
  save(data);
  return { ok: true, draft: d };
}

function rejectDraft(userId, id, reason) {
  const data = load();
  const d = data.drafts.find((x) => x.id === id && x.userId === userId);
  if (!d) return { ok: false, error: `پیش‌نویس «${id}» پیدا نشد.` };
  if (d.status !== 'draft') return { ok: false, error: `پیش‌نویس «${id}» قبلاً ${d.status} شده است.` };
  d.status = 'rejected';
  d.history.push({ at: new Date().toISOString(), event: 'rejected', reason: String(reason || '').slice(0, 300) });
  save(data);
  return { ok: true, draft: d, note: 'پیش‌نویس رد شد؛ هیچ کاری انجام نشد.' };
}

// Approve: marks the draft approved AND performs the send step when
// one is wired (sendFn, injected by the caller). If no send function
// is given, approval only records the decision — the build step is
// the caller's job, and the result says so plainly.
async function approveDraft(userId, id, opts = {}) {
  const data = load();
  const d = data.drafts.find((x) => x.id === id && x.userId === userId);
  if (!d) return { ok: false, error: `پیش‌نویس «${id}» پیدا نشد.` };
  if (d.status !== 'draft') return { ok: false, error: `پیش‌نویس «${id}» قبلاً ${d.status} شده است؛ دوباره تایید نمی‌شود.` };
  d.status = 'approved';
  d.history.push({ at: new Date().toISOString(), event: 'approved' });
  save(data);
  if (typeof opts.sendFn === 'function') {
    try {
      const sent = await opts.sendFn(d);
      d.history.push({ at: new Date().toISOString(), event: 'sent', detail: JSON.stringify(sent).slice(0, 200) });
      save(data);
      return { ok: true, draft: d, sent };
    } catch (err) {
      d.status = 'approved-send-failed';
      d.history.push({ at: new Date().toISOString(), event: 'send-failed', detail: String((err && err.message) || err).slice(0, 200) });
      save(data);
      return { ok: false, draft: d, error: `تایید شد ولی ارسال نشد: ${String((err && err.message) || err).slice(0, 200)}` };
    }
  }
  return { ok: true, draft: d, sent: null, note: 'تایید شد؛ ارسال/ساخت با خودِ فراخواننده است (sendFn داده نشد).' };
}

module.exports = { STORE_FILE, createDraft, listDrafts, getDraft, editDraft, rejectDraft, approveDraft };
