'use strict';
// v6.1 readiness gating — gate item 6.
//
//  - readiness.checkReadiness lists EVERY capability present/missing
//    honestly (✓/✕ per check, never a bare "ready");
//  - readyFor() gates a proposal on the exact missing subset;
//  - a game proposal is REFUSED PLAINLY when gamedev-ai is missing
//    (no proposal, no تایید/لغو pair, no build, no file);
//  - /readiness output lists each capability present/missing.
// Module part runs in-process; the refusal + /readiness legs run the
// real server through test/v6.1-harness.js (own stub port, no
// collision with local-test.js port 18081).
// Run: node test/v6.1-readiness.js (exit 0 = all pass)
const fs = require('node:fs');
const readiness = require('../readiness');
const H = require('./v6.1-harness');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}

(async () => {
  // --- module part ----------------------------------------------------------
  const r = await readiness.checkReadiness();
  const ids = r.checks.map((c) => c.id);
  check('checkReadiness covers every known capability id',
    ['node', 'ffmpeg', 'python3', 'telethon', 'pytgcalls', 'pptx', 'demucs', 'cv2', 'media-tools', 'playwright', 'gemini-key', 'pollinations-text', 'game-builder', 'gamedev-ai']
      .every((id) => ids.includes(id)),
    `ids=${ids.join(',')}`);
  check('every check carries a boolean ok + a label',
    r.checks.every((c) => typeof c.ok === 'boolean' && typeof c.label === 'string' && c.label.length > 0));
  check('missing[] is exactly the failed checks',
    JSON.stringify([...r.missing].sort()) === JSON.stringify(r.checks.filter((c) => !c.ok).map((c) => c.id).sort()));
  check('formatReadiness lists each capability with ✓ or ✕ (honest, per-capability)',
    (() => {
      const t = readiness.formatReadiness(r);
      return r.checks.every((c) => t.includes(c.label) && (t.includes(`✓ ${c.label}`) || t.includes(`✕ ${c.label}`)));
    })());
  check('readyFor: all-ready result gates nothing',
    readiness.readyFor({ missing: [] }, ['game-builder', 'gamedev-ai']).length === 0);
  check('readyFor: fabricated missing subset is returned exactly',
    JSON.stringify(readiness.readyFor({ missing: ['gamedev-ai', 'demucs'] }, ['node', 'game-builder', 'gamedev-ai'])) === JSON.stringify(['gamedev-ai']));
  check('game-builder check really builds a template (not code presence)',
    r.checks.find((c) => c.id === 'game-builder')?.ok === true);
  console.log(`      readiness on this VM: missing = ${r.missing.join(', ') || '(none)'}`);

  // --- harness leg 1: gamedev-ai missing -> plain refusal, no proposal ------
  // Spawn WITHOUT any Gemini key (env override deletes it).
  const hNoKey = await H.start({ port: 18083, tag: 'readiness-nokey', env: { GEMINI_API_KEY: undefined, GEMINI_API_KEY_2: undefined } });
  try {
    const started = await hNoKey.waitForStartup();
    check('bot starts without a Gemini key', started);
    const sBefore = hNoKey.calls.sendMessage.length;
    hNoKey.enqueueUpdate(H.dmMsg(1, 'بازی runner بساز'));
    const refused = await hNoKey.waitFor(() => hNoKey.calls.sendMessage.length > sBefore
      && hNoKey.lastSendText().includes('هوش مصنوعی وصل نیست'), 90000);
    check('game proposal refused plainly when gamedev-ai missing',
      refused, `last=${hNoKey.lastSendText().slice(0, 160)}`);
    await hNoKey.waitForQuiet();
    check('refusal carries NO تایید/لغو pair (no proposal was registered)',
      !hNoKey.findButtonMessage('confirm:'));
    check('refusal triggers NO build and NO file send',
      hNoKey.calls.sendDocument.length === 0);
  } finally {
    try { hNoKey.child.kill('SIGKILL'); } catch { /* ignore */ }
    await new Promise((res) => setTimeout(res, 300));
  }

  // --- harness leg 2: /readiness lists each capability honestly -------------
  const h = await H.start({ port: 18084, tag: 'readiness' });
  try {
    const started = await h.waitForStartup();
    check('bot starts with a Gemini key', started);
    const sBefore = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(1, '/readiness'));
    const got = await h.waitFor(() => h.calls.sendMessage.length > sBefore
      && h.lastSendText().includes('آمادگی ابزارها'), 90000);
    check('/readiness answers with the readiness list', got, `last=${h.lastSendText().slice(0, 160)}`);
    const text = h.lastSendText();
    check('/readiness names the game builder capability',
      text.includes('Game builder') || text.includes('بازی'));
    check('/readiness shows BOTH present (✓) and missing (✕) honestly on this VM',
      text.includes('✓') && text.includes('✕'), text.slice(0, 300));
    check('/readiness never claims a missing tool as ready (demucs/telethon are ✕ here)',
      /✕ (Demucs|Telethon)/.test(text), text.slice(0, 400));
  } finally {
    try { h.child.kill('SIGKILL'); } catch { /* ignore */ }
    await new Promise((res) => setTimeout(res, 300));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
