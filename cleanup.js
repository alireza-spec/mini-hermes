// cleanup.js — Mini-Hermes v6.4: cleanup section (user order 2026-12-02 02:33).
//
// Lists the files, videos and things the bot downloaded or made FOR the
// user and lets him delete them one by one or all together, so the disk
// never fills like the Altare box did (51 GiB of 40 GiB — dead, and the
// user is guarding against the same fate here on the 32 GB codespace).
//
// What is listed: ONLY entries in os.tmpdir() whose name starts with
// `mini-hermes-` — that is where every bot-made/downloaded file lands
// (downloads.js mini-hermes-dl-*, build.js mini-hermes-builds,
// games/sites/docs/images/gifs/vocals/quotes/browser shots, the
// mini-hermes-<userId>-* user files, stream/rtmp temp dirs). Sizes are
// read from disk, never guessed; a "deleted" claim needs the file
// verified gone afterwards.
//
// What is NEVER listed and NEVER deletable here (by design, not by
// accident): tools, skills, code, configs, secrets, state files
// (memory.local.json, schedules.local.json, secrets.local.json), the
// repo itself, node_modules, vendored wheels, the bot log — anything
// that is not a mini-hermes-* entry in the temp dir. The resolver
// refuses path traversal (../, absolute paths, separators) and
// symlinks that escape the temp dir, so a tampered button or text
// argument cannot delete outside the allowed root.
//
// Approval gate (user order 2026-12-02 00:20): every delete proposes
// first with a تایید/لغو card (approval.propose, confirmKind
// 'skill-confirm', consumed once, 5-minute expiry) and runs ONLY on
// his tap. Delete-all proposes with a snapshot of the exact names
// listed at proposal time — files created after the snapshot are
// never deleted by that confirmation.
//
// Disk status comes from selftest (one source of truth): warn below
// 10 GB free, critical below the 8 GB floor.
//
// Pure node built-ins only. No secrets, no network, no installs.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const approval = require('./approval');
const selftest = require('./selftest');

const TMP_PREFIX = 'mini-hermes-';
// "تازه" — made in the last 5 minutes. The list flags it so the UI can
// warn (it may still be mid-download); deletion itself is his call.
const FRESH_MS = 5 * 60 * 1000;

function tmpDir(opts) {
  return path.resolve((opts && opts.tmpDir) || os.tmpdir());
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
  return `${(n / 1073741824).toFixed(1)} GB`;
}

// Recursive byte size of a directory (sync, skips unreadable entries).
// `root` is the allowed temp dir (test fixtures pass their own root);
// symlinks inside are followed only when they resolve inside it.
function dirSize(dir, root) {
  const allowed = root || os.tmpdir();
  let total = 0;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) total += dirSize(p, allowed);
      else if (e.isFile()) total += fs.statSync(p).size;
      // Symlinks inside a listed dir are counted only when they resolve
      // inside the temp dir — a link out is never followed for size.
      else if (e.isSymbolicLink()) {
        const real = fs.realpathSync(p);
        if (real === allowed || real.startsWith(allowed + path.sep)) {
          const st = fs.statSync(p);
          total += st.isDirectory() ? dirSize(p, allowed) : st.size;
        }
      }
    } catch { /* unreadable entry — skip, never crash the list */ }
  }
  return total;
}

// --- Listing ---------------------------------------------------------------

// One temp-dir entry: { id, name, kind, bytes, mtimeMs, fresh }.
// Symlinked entries are NEVER listed: a link is not a bot-made file,
// and listing it would invite deleting through it. Broken/unreadable
// entries are skipped, never faked.
function listGenerated(opts) {
  const tmp = tmpDir(opts);
  const items = [];
  let names = [];
  try { names = fs.readdirSync(tmp); } catch (e) {
    return { ok: false, error: `پوشه‌ی موقت خوانده نشد: ${e.message}` };
  }
  for (const name of names) {
    if (!name.startsWith(TMP_PREFIX)) continue; // tools/skills/code/state: never listed
    const p = path.join(tmp, name);
    let st;
    try {
      const lst = fs.lstatSync(p);
      if (lst.isSymbolicLink()) continue; // never list a symlink
      st = fs.statSync(p);
    } catch { continue; }
    const isDir = st.isDirectory();
    const bytes = isDir ? dirSize(p, tmp) : st.size;
    const mtimeMs = st.mtimeMs;
    items.push({
      id: name,
      name,
      kind: isDir ? 'dir' : 'file',
      bytes,
      mtimeMs,
      mtime: new Date(mtimeMs).toISOString(),
      fresh: (Date.now() - mtimeMs) < FRESH_MS,
    });
  }
  items.sort((a, b) => b.bytes - a.bytes); // biggest first — most useful for freeing space
  const totalBytes = items.reduce((s, i) => s + i.bytes, 0);
  const disk = selftest.diskInfo();
  const result = {
    ok: true,
    kind: 'cleanup-list',
    tmpDir: tmp,
    count: items.length,
    totalBytes,
    items,
    disk: disk.ok ? { totalGB: disk.totalGB, usedGB: disk.usedGB, freeGB: disk.freeGB, level: selftest.diskLevel(disk.freeGB) } : null,
    diskError: disk.ok ? undefined : disk.error,
  };
  result.output = formatCleanupList(result);
  return result;
}

function formatCleanupList(r) {
  const lines = ['<b>▤ پاک‌سازی فایل‌ها</b>'];
  if (r.disk) {
    lines.push(`دیسک: ${r.disk.usedGB} GB استفاده‌شده از ${r.disk.totalGB} GB — ${r.disk.freeGB} GB آزاد${r.disk.level === 'critical' ? ' — بحرانی! زیر کف ۸ GB' : r.disk.level === 'warn' ? ' — دارد پر می‌شود (هشدار زیر ۱۰ GB)' : ''}`);
  } else if (r.diskError) {
    lines.push(`دیسک خوانده نشد: ${escapeHtml(r.diskError)}`);
  }
  if (!r.items.length) {
    lines.push('چیزی برای پاک کردن نیست — فایل دانلود/ساخته‌شده‌ای روی دیسک نیست.');
    lines.push('ابزارها و مهارت‌ها اینجا لیست نمی‌شوند و پاک نمی‌شوند.');
    return lines.join('\n');
  }
  lines.push(`فایل‌های دانلود/ساخته‌شده: ${r.count} مورد — در مجموع ${formatSize(r.totalBytes)}`);
  for (const it of r.items.slice(0, 50)) {
    const name = it.name.length > 60 ? `…${it.name.slice(-59)}` : it.name;
    lines.push(`• ${escapeHtml(name)} — ${formatSize(it.bytes)}${it.kind === 'dir' ? ' (پوشه)' : ''}${it.fresh ? ' — تازه' : ''}`);
  }
  if (r.items.length > 50) lines.push(`…و ${r.items.length - 50} مورد دیگر.`);
  lines.push('برای حذف، روی فایل بزن؛ «حذف همه» همه‌ی این لیست را با یک تایید پاک می‌کند. ابزارها و مهارت‌ها هرگز اینجا نیستند.');
  return lines.join('\n');
}

// --- Disk status -----------------------------------------------------------

function diskStatus() {
  const d = selftest.checkDiskGuard();
  if (!d.ok) return { ok: false, error: d.error };
  return {
    ok: true,
    kind: 'cleanup-disk',
    level: d.level,
    freeGB: d.freeGB,
    totalGB: d.totalGB,
    usedGB: d.usedGB,
    floorGB: d.floorGB,
    warnGB: d.warnGB,
    output: `<b>▤ وضعیت دیسک</b>\n${escapeHtml(d.message)}`,
  };
}

// --- Safe resolution (the security core) -----------------------------------

// Resolves a user-supplied target name to an absolute path that is
// provably inside the temp dir and provably a mini-hermes-* entry.
// Returns { ok, abs, name, kind, bytes } or { ok:false, error }.
// Refused: empty names, separators, '..', absolute paths, names
// without the prefix, missing entries, and symlinks escaping the root.
function resolveCleanupTarget(target, opts) {
  const t = String(target || '').trim();
  if (!t) return { ok: false, error: 'نام فایل را بده.' };
  if (t !== path.basename(t)) return { ok: false, error: 'این نام مسیر دارد — فقط نام فایلِ لیست‌شده قابل حذف است.' };
  if (t === '..' || t === '.' || t.includes('..')) return { ok: false, error: 'این نام مجاز نیست.' };
  if (!t.startsWith(TMP_PREFIX)) return { ok: false, error: 'فقط فایل‌های دانلود/ساخته‌شده (mini-hermes-*) از اینجا پاک می‌شوند — ابزارها و مهارت‌ها هرگز.' };
  const tmp = tmpDir(opts);
  const abs = path.join(tmp, t);
  if (abs !== tmp && !abs.startsWith(tmp + path.sep)) return { ok: false, error: 'این مسیر خارج از پوشه‌ی مجاز است.' };
  let lst;
  try { lst = fs.lstatSync(abs); } catch {
    return { ok: false, error: `«${t}» پیدا نشد — شاید همین حالا پاک شده.` };
  }
  if (lst.isSymbolicLink()) {
    let real;
    try { real = fs.realpathSync(abs); } catch {
      return { ok: false, error: `«${t}» لینک خراب است — حذف نمی‌شود.` };
    }
    if (real !== tmp && !real.startsWith(tmp + path.sep)) {
      return { ok: false, error: `«${t}» لینکی به بیرون از پوشه‌ی مجاز است — حذف نمی‌شود.` };
    }
  }
  let st;
  try { st = fs.statSync(abs); } catch {
    return { ok: false, error: `«${t}» خوانده نشد.` };
  }
  return {
    ok: true,
    abs,
    name: t,
    kind: st.isDirectory() ? 'dir' : 'file',
    bytes: st.isDirectory() ? dirSize(abs, tmp) : st.size,
    fresh: (Date.now() - st.mtimeMs) < FRESH_MS,
  };
}

// --- Deletion --------------------------------------------------------------

// Delete ONE listed item. Without confirmed:true this only PROPOSES
// (تایید/لغو card via the generic skill-confirm executor); with
// confirmed:true it deletes and verifies the path is gone.
function deleteItem(target, confirmed, opts) {
  const r = resolveCleanupTarget(target, opts);
  if (!r.ok) return r;
  if (!confirmed) {
    const detail = `«${r.name}» (${r.kind === 'dir' ? 'پوشه' : 'فایل'}، ${formatSize(r.bytes)}) پاک شود؟${r.fresh ? ' این فایل تازه ساخته شده — اگر همین حالا در حال دانلود/ساخت است، حذفش آن کار را خراب می‌کند.' : ''} برگشت ندارد.`;
    return approval.propose('cleanup-delete', detail, { action: 'delete', target: r.name });
  }
  try {
    if (r.kind === 'dir') fs.rmSync(r.abs, { recursive: true, force: true });
    else fs.unlinkSync(r.abs);
  } catch (e) {
    return { ok: false, error: `حذف نشد: ${e.message}` };
  }
  if (fs.existsSync(r.abs)) {
    return { ok: false, error: `«${r.name}» هنوز روی دیسک هست — حذف تایید نشد.` };
  }
  return {
    ok: true,
    kind: 'cleanup-delete',
    name: r.name,
    freedBytes: r.bytes,
    output: `حذف شد: ${escapeHtml(r.name)} — ${formatSize(r.bytes)} آزاد شد (روی دیسک تایید شد).`,
  };
}

// Delete ALL listed items. Without confirmed:true this snapshots the
// current list and PROPOSES with those exact names; with confirmed:true
// it deletes ONLY the snapshot names (files created after the snapshot
// are never touched). Each deletion is verified gone; missing items
// are reported as skipped, never as deleted.
function deleteAll(names, confirmed, opts) {
  if (!confirmed) {
    const list = listGenerated(opts);
    if (!list.ok) return list;
    if (!list.items.length) return { ok: false, error: 'چیزی برای پاک کردن نیست.' };
    const snapshot = list.items.map((i) => i.name);
    const detail = `همه‌ی ${snapshot.length} فایل دانلود/ساخته‌شده (${formatSize(list.totalBytes)}) پاک شود؟ برگشت ندارد — ابزارها و مهارت‌ها دست نمی‌خورند.`;
    return approval.propose('cleanup-delete-all', detail, { action: 'delete-all', names: snapshot });
  }
  const snapshot = Array.isArray(names) ? names.filter((n) => typeof n === 'string') : [];
  if (!snapshot.length) {
    return { ok: false, error: 'لیست تاییدشده خالی است — چیزی پاک نشد. دوباره لیست را ببین و «حذف همه» را بزن.' };
  }
  const deleted = [];
  const skipped = [];
  let freedBytes = 0;
  for (const name of snapshot) {
    const r = resolveCleanupTarget(name, opts);
    if (!r.ok) { skipped.push({ name, reason: r.error }); continue; }
    try {
      if (r.kind === 'dir') fs.rmSync(r.abs, { recursive: true, force: true });
      else fs.unlinkSync(r.abs);
    } catch (e) {
      skipped.push({ name, reason: `حذف نشد: ${e.message}` });
      continue;
    }
    if (fs.existsSync(r.abs)) {
      skipped.push({ name, reason: 'هنوز روی دیسک هست — حذف تایید نشد.' });
      continue;
    }
    deleted.push({ name, bytes: r.bytes });
    freedBytes += r.bytes;
  }
  const lines = [`<b>▤ پاک‌سازی همه</b>`, `حذف شد: ${deleted.length} مورد — ${formatSize(freedBytes)} آزاد شد (روی دیسک تایید شد).`];
  if (deleted.length) lines.push(deleted.slice(0, 20).map((d) => `• ${escapeHtml(d.name)} — ${formatSize(d.bytes)}`).join('\n'));
  if (skipped.length) lines.push(`رد شد (${skipped.length}): ${skipped.slice(0, 10).map((s) => `${escapeHtml(s.name)} — ${escapeHtml(s.reason)}`).join('؛ ')}`);
  return { ok: true, kind: 'cleanup-delete-all', deleted, skipped, freedBytes, output: lines.join('\n') };
}

module.exports = {
  TMP_PREFIX, FRESH_MS,
  listGenerated, formatCleanupList, formatSize, dirSize,
  diskStatus, resolveCleanupTarget, deleteItem, deleteAll,
};
