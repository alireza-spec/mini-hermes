// test/v6.4-cleanup.js — v6.4 cleanup section tests (standalone, OFFLINE).
// Run: node test/v6.4-cleanup.js (exit 0 = all pass).
// Covers the user order 2026-12-02 02:33 (list the files/videos the bot
// downloaded or made for him, delete one by one or all together, never
// tools/skills) and the standing honesty rule (sizes and freed space
// measured from disk; a "deleted" claim needs the file verified gone).
// Everything runs against fixture temp dirs — no real bot files, no
// network, no keys.
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cleanup = require('../cleanup');
const skills = require('../skills');

const TMP = path.join(os.tmpdir(), `cleanup-test-${Date.now()}`);
const OUTSIDE = path.join(os.tmpdir(), `cleanup-outside-${Date.now()}`);
fs.mkdirSync(TMP, { recursive: true });
fs.mkdirSync(OUTSIDE, { recursive: true });
const OPTS = { tmpDir: TMP };

let pass = 0;
let fail = 0;
async function check(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`  ok - ${name}`);
  } catch (err) {
    fail++;
    console.log(`FAIL - ${name}: ${err.message}`);
  }
}

function write(p, size) {
  fs.writeFileSync(p, Buffer.alloc(size, 'x'));
}

(async () => {
  // --- Fixture: 3 listed items + 2 protected non-prefixed files ----------
  write(path.join(TMP, 'mini-hermes-a.txt'), 100);
  write(path.join(TMP, 'mini-hermes-game-1.html'), 200);
  write(path.join(TMP, 'mini-hermes-old.txt'), 300);
  fs.utimesSync(path.join(TMP, 'mini-hermes-old.txt'), new Date(Date.now() - 3600000), new Date(Date.now() - 3600000));
  fs.mkdirSync(path.join(TMP, 'mini-hermes-dl-1'));
  write(path.join(TMP, 'mini-hermes-dl-1', 'f1.mp4'), 50);
  write(path.join(TMP, 'mini-hermes-dl-1', 'f2.mp4'), 150);
  write(path.join(TMP, 'other.txt'), 999); // no prefix: never listed
  write(path.join(TMP, 'notes.txt'), 999); // no prefix: never listed

  // --- 0. formatSize boundaries -------------------------------------------
  await check('formatSize boundaries', () => {
    assert.strictEqual(cleanup.formatSize(0), '0 B');
    assert.strictEqual(cleanup.formatSize(1023), '1023 B');
    assert.strictEqual(cleanup.formatSize(1024), '1.0 KB');
    assert.strictEqual(cleanup.formatSize(1536), '1.5 KB');
    assert.strictEqual(cleanup.formatSize(1048576), '1.0 MB');
    assert.strictEqual(cleanup.formatSize(1073741824), '1.0 GB');
  });

  // --- 1. List: only mini-hermes-* items, real sizes, biggest first ------
  await check('list: only prefixed items, real sizes, biggest first', () => {
    const r = cleanup.listGenerated(OPTS);
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.count, 4, JSON.stringify(r.items.map((i) => i.name)));
    assert.strictEqual(r.totalBytes, 800, `total ${r.totalBytes}`);
    assert.strictEqual(r.items[0].name, 'mini-hermes-old.txt', 'biggest first');
    assert.strictEqual(r.items[0].bytes, 300);
    const dir = r.items.find((i) => i.name === 'mini-hermes-dl-1');
    assert.ok(dir && dir.kind === 'dir' && dir.bytes === 200, 'dir size is the recursive sum');
    assert.ok(!r.items.some((i) => i.name === 'other.txt' || i.name === 'notes.txt'), 'non-prefixed files never listed');
    assert.ok(r.output.includes('800 B') || r.output.includes('0.8 KB'), 'output carries the real total');
  });

  // --- 2. Fresh flag -------------------------------------------------------
  await check('fresh flag: new file fresh, hour-old file not', () => {
    const r = cleanup.listGenerated(OPTS);
    const fresh = r.items.find((i) => i.name === 'mini-hermes-a.txt');
    const old = r.items.find((i) => i.name === 'mini-hermes-old.txt');
    assert.strictEqual(fresh.fresh, true);
    assert.strictEqual(old.fresh, false);
  });

  // --- 3. Traversal + non-prefixed targets refused, nothing deleted -------
  await check('traversal/non-prefixed targets refused, nothing deleted', () => {
    for (const t of ['../x', '/etc/passwd', 'mini-hermes-../x', '', 'other.txt', 'notes.txt', '..', 'mini-hermes-']) {
      const r = cleanup.deleteItem(t, true, OPTS);
      assert.strictEqual(r.ok, false, `${t} must be refused`);
    }
    assert.ok(fs.existsSync(path.join(TMP, 'other.txt')), 'other.txt survives');
    assert.ok(fs.existsSync(path.join(TMP, 'mini-hermes-a.txt')), 'listed file survives refused deletes');
  });

  // --- 4. Symlink escape: never listed, never deletable --------------------
  await check('symlink escape: not listed, delete refused, outside file survives', () => {
    write(path.join(OUTSIDE, 'important.txt'), 123);
    try { fs.symlinkSync(path.join(OUTSIDE, 'important.txt'), path.join(TMP, 'mini-hermes-link')); } catch { /* already linked */ }
    const r = cleanup.listGenerated(OPTS);
    assert.ok(!r.items.some((i) => i.name === 'mini-hermes-link'), 'symlink never listed');
    const d = cleanup.deleteItem('mini-hermes-link', true, OPTS);
    assert.strictEqual(d.ok, false, 'symlink delete must be refused');
    assert.ok(fs.existsSync(path.join(OUTSIDE, 'important.txt')), 'outside file survives');
  });

  // --- 5. Single delete without confirm: proposes, deletes nothing --------
  await check('single delete proposes (تایید/لغو) and deletes nothing', () => {
    const r = cleanup.deleteItem('mini-hermes-a.txt', false, OPTS);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.needsConfirm, true);
    assert.strictEqual(r.confirmKind, 'skill-confirm');
    assert.deepStrictEqual(r.confirmArgs, { action: 'delete', target: 'mini-hermes-a.txt' });
    assert.ok(fs.existsSync(path.join(TMP, 'mini-hermes-a.txt')), 'file still there after propose');
  });

  // --- 6. Single delete confirmed: real freed bytes, verified gone --------
  await check('single delete confirmed: freed bytes real, file gone, siblings intact', () => {
    const r = cleanup.deleteItem('mini-hermes-a.txt', true, OPTS);
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.freedBytes, 100);
    assert.ok(!fs.existsSync(path.join(TMP, 'mini-hermes-a.txt')), 'file verified gone');
    assert.ok(fs.existsSync(path.join(TMP, 'mini-hermes-game-1.html')), 'sibling intact');
    assert.ok(fs.existsSync(path.join(TMP, 'other.txt')), 'protected file intact');
  });

  // --- 7. Delete-all proposes with the exact snapshot ----------------------
  let snapshot;
  await check('delete-all proposes with snapshot names, deletes nothing', () => {
    const r = cleanup.deleteAll(null, false, OPTS);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.needsConfirm, true);
    assert.strictEqual(r.confirmKind, 'skill-confirm');
    assert.strictEqual(r.confirmArgs.action, 'delete-all');
    snapshot = r.confirmArgs.names;
    assert.ok(Array.isArray(snapshot) && snapshot.length === 3, `snapshot ${JSON.stringify(snapshot)}`);
    assert.ok(snapshot.includes('mini-hermes-game-1.html') && snapshot.includes('mini-hermes-dl-1') && snapshot.includes('mini-hermes-old.txt'));
    assert.ok(fs.existsSync(path.join(TMP, 'mini-hermes-game-1.html')), 'nothing deleted by the proposal');
  });

  // --- 8. Delete-all confirmed: only the snapshot, post-snapshot survives --
  await check('delete-all confirmed: only snapshot deleted, later file survives, missing skipped', () => {
    write(path.join(TMP, 'mini-hermes-new.txt'), 77); // created AFTER the snapshot
    const names = [...snapshot, 'mini-hermes-gone.txt']; // bogus name must be skipped, not fatal
    const r = cleanup.deleteAll(names, true, OPTS);
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.deleted.length, 3, JSON.stringify(r.deleted));
    assert.strictEqual(r.freedBytes, 700, `freed ${r.freedBytes}`); // 200 + 300 + 200
    assert.ok(!fs.existsSync(path.join(TMP, 'mini-hermes-game-1.html')));
    assert.ok(!fs.existsSync(path.join(TMP, 'mini-hermes-dl-1')));
    assert.ok(!fs.existsSync(path.join(TMP, 'mini-hermes-old.txt')));
    assert.ok(fs.existsSync(path.join(TMP, 'mini-hermes-new.txt')), 'post-snapshot file survives');
    assert.strictEqual(r.skipped.length, 1, 'bogus name skipped');
    assert.ok(fs.existsSync(path.join(TMP, 'other.txt')), 'protected file intact');
  });

  // --- 9. Delete-all confirmed with empty names: nothing happens -----------
  await check('delete-all confirmed with empty names refuses', () => {
    const r = cleanup.deleteAll([], true, OPTS);
    assert.strictEqual(r.ok, false);
    assert.ok(fs.existsSync(path.join(TMP, 'mini-hermes-new.txt')));
  });

  // --- 10. Directory delete: recursive, freed bytes = recursive sum --------
  await check('directory delete: recursive, freed bytes real', () => {
    fs.mkdirSync(path.join(TMP, 'mini-hermes-builds'));
    write(path.join(TMP, 'mini-hermes-builds', 'a.js'), 40);
    fs.mkdirSync(path.join(TMP, 'mini-hermes-builds', 'sub'));
    write(path.join(TMP, 'mini-hermes-builds', 'sub', 'b.js'), 60);
    const r = cleanup.deleteItem('mini-hermes-builds', true, OPTS);
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.freedBytes, 100);
    assert.ok(!fs.existsSync(path.join(TMP, 'mini-hermes-builds')));
  });

  // --- 11. Disk status is real ----------------------------------------------
  await check('diskStatus: real numbers from the system', () => {
    const d = cleanup.diskStatus();
    assert.strictEqual(d.ok, true, d.error);
    assert.ok(d.totalGB > 0 && d.freeGB >= 0 && d.usedGB >= 0);
    assert.ok(['ok', 'warn', 'critical'].includes(d.level));
    assert.strictEqual(d.floorGB, 8);
    assert.strictEqual(d.warnGB, 10);
  });

  // --- 12. Skills wiring: 169/169/0, in sync, skill runs -------------------
  await check('skills: 169/169/0, in sync with disk', () => {
    const cov = skills.listSkills();
    assert.strictEqual(cov.total, 169, `total ${cov.total}`);
    assert.strictEqual(cov.wired, 169, `wired ${cov.wired}`);
    assert.strictEqual(cov.missing, 0);
    assert.ok(cov.skills.some((s) => s.name === 'cleanup-files' && s.status === 'wired'));
    assert.strictEqual(skills.verifyCoverageAgainstDisk().inSync, true);
  });
  await check('skill run: list + disk + delete-refusal through runSkill', async () => {
    const l = await skills.runSkill('cleanup-files', { action: 'list' });
    assert.strictEqual(l.ok, true, l.error);
    assert.ok(Array.isArray(l.items), 'list returns items');
    const d = await skills.runSkill('cleanup-files', { action: 'disk' });
    assert.strictEqual(d.ok, true, d.error);
    const del = await skills.runSkill('cleanup-files', { action: 'delete', target: 'mini-hermes-no-such-file-xyz' });
    assert.strictEqual(del.ok, false, 'missing target refuses honestly');
  });

  // --- 13. Static guard: the module proposes through approval, never fakes --
  await check('guard: cleanup.js gates deletes through approval.propose', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'cleanup.js'), 'utf8');
    assert.ok(src.includes("approval.propose('cleanup-delete'"), 'single delete proposes');
    assert.ok(src.includes("approval.propose('cleanup-delete-all'"), 'delete-all proposes');
    assert.ok(src.includes('fs.existsSync(r.abs)') && src.includes('هنوز روی دیسک هست'), 'deletion verified gone');
    assert.ok(src.includes("startsWith(TMP_PREFIX)"), 'prefix gate present');
    assert.ok(src.includes('realpathSync'), 'symlink escape check present');
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ }
  try { fs.rmSync(OUTSIDE, { recursive: true, force: true }); } catch { /* ignore */ }

  console.log(`\nv6.4-cleanup: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('TEST CRASH:', e); process.exit(1); });
