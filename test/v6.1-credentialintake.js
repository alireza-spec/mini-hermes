'use strict';
// v6.1 credential intake in the bot DM — gate item 36.
//
//  - a dummy token sent in DM by an allowlisted user is STORED
//    (secrets file, chmod 600) and the bot confirms ONLY the label —
//    the value NEVER appears in the reply, the server log, or the
//    memory file (the chmod-600 store itself must hold the value —
//    that is how /secret gives it back to the owner in DM);
//  - the owner CAN get the stored value back in DM (/secret <label>);
//  - the same token in a GROUP is refused (DM-only, nothing stored);
//  - a non-allowlisted user is refused (ignored, no reply, no store).
// The dummy value is obviously fake and the test store file is
// deleted at the end. Real server over test/v6.1-harness.js.
// Run: node test/v6.1-credentialintake.js (exit 0 = all pass)
const fs = require('node:fs');
const H = require('./v6.1-harness');

const DUMMY = 'DUMMY-TOKEN-TEST-12345';
const LABEL = 'testkey';

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}

(async () => {
  const h = await H.start({ port: 18088, tag: 'credential' });
  const secretsFile = `${h.storeBase}-secrets.json`;
  const memoryFile = `${h.storeBase}-memory.json`;
  try {
    const started = await h.waitForStartup();
    check('bot starts for the credential-intake run', started);

    // --- DM store by an allowlisted user -----------------------------------
    // v6.3: storing a secret is APPROVAL-GATED — the paste only
    // PROPOSES (transient hold); the file is written only when he
    // taps تایید on the secret-store card. So: card first, then tap.
    const s0 = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(1, `ذخیره ${LABEL}: ${DUMMY}`));
    const cardArrived = await h.waitFor(() => !!h.findButtonMessage('confirm:', s0), 15000);
    const card = cardArrived ? h.findButtonMessage('confirm:', s0) : null;
    check('DM token message proposes a store card (تایید/لغو), it does not store on paste',
      !!card, `last=${h.lastSendText().slice(0, 160)}`);
    check('store card names ONLY the label (value never shown on the card)',
      !!card && card.text.includes(LABEL) && !card.text.includes(DUMMY),
      card ? card.text.slice(0, 200) : 'no card');
    check('paste alone stores NOTHING yet (file absent or value absent)',
      !fs.existsSync(secretsFile) || !fs.readFileSync(secretsFile, 'utf8').includes(DUMMY));
    const yesCb = h.buttonCallback(card, 'تایید');
    check('store card carries a wired تایید button', !!yesCb && /^confirm:[^:]+:yes$/.test(yesCb || ''));
    const eBefore = h.calls.editMessageText.length;
    h.enqueueUpdate(H.callbackUpdate(2, yesCb));
    const stored = await h.waitFor(() => h.calls.editMessageText.slice(eBefore)
      .some((c) => (c.text || '').includes('ذخیره شد')), 15000);
    check('تایید on the card -> value stored (card edited to «ذخیره شد»)',
      stored, `lastEdit=${h.lastEditText().slice(0, 160)}`);
    check('stored file exists and is chmod 600',
      fs.existsSync(secretsFile) && (fs.statSync(secretsFile).mode & 0o777) === 0o600,
      fs.existsSync(secretsFile) ? `mode=${(fs.statSync(secretsFile).mode & 0o777).toString(8)}` : 'no file');
    check('value IS in the chmod-600 store (that is the store, not an echo)',
      fs.existsSync(secretsFile) && fs.readFileSync(secretsFile, 'utf8').includes(DUMMY));
    check('server log never contains the value',
      !h.childOut.includes(DUMMY));
    check('memory file never contains the value',
      !fs.existsSync(memoryFile) || !fs.readFileSync(memoryFile, 'utf8').includes(DUMMY));

    // --- لغو on a second store card -> nothing stored ------------------------
    const sCancel = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(3, 'ذخیره cancelkey: DUMMY-TOKEN-TEST-99999'));
    const card2Arrived = await h.waitFor(() => !!h.findButtonMessage('confirm:', sCancel), 15000);
    const card2 = card2Arrived ? h.findButtonMessage('confirm:', sCancel) : null;
    check('second paste also proposes a card (not a silent store)', !!card2);
    const noCb2 = h.buttonCallback(card2, 'لغو');
    const e2 = h.calls.editMessageText.length;
    h.enqueueUpdate(H.callbackUpdate(4, noCb2));
    const cancelled = await h.waitFor(() => h.calls.editMessageText.slice(e2)
      .some((c) => (c.text || '').includes('لغو شد')), 15000);
    check('لغو on the store card -> «لغو شد»', cancelled);
    const afterCancel = fs.existsSync(secretsFile) ? fs.readFileSync(secretsFile, 'utf8') : '';
    check('لغو stores NOTHING (cancelkey value absent from the store)',
      !afterCancel.includes('DUMMY-TOKEN-TEST-99999'));

    // --- owner gets it back in DM -------------------------------------------
    const s1 = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(5, `کلید ${LABEL} رو بده`));
    const back = await h.waitFor(() => h.calls.sendMessage.length > s1
      && h.lastSendText().includes(DUMMY), 10000);
    check('owner can retrieve the stored value back in DM (/secret path)',
      back, `reply=${h.lastSendText().slice(0, 120)}`);

    // --- same token in a group -> refused, nothing stored --------------------
    const s2 = h.calls.sendMessage.length;
    h.enqueueUpdate(H.groupMsg(6, `@testbot ذخیره groupkey: ${DUMMY}`));
    const groupRefused = await h.waitFor(() => h.calls.sendMessage.length > s2
      && h.lastSendText().includes('خصوصی'), 10000);
    check('group token message is refused with the DM-only note',
      groupRefused, `reply=${h.lastSendText().slice(0, 160)}`);
    const afterGroup = fs.existsSync(secretsFile) ? fs.readFileSync(secretsFile, 'utf8') : '';
    check('group attempt stored NOTHING (no groupkey label in the store)',
      !afterGroup.includes('groupkey'));
    check('group refusal reply never echoes the value',
      !h.lastSendText().includes(DUMMY));

    // --- non-allowlisted user -> ignored entirely -----------------------------
    const countsBefore = h.counts();
    h.enqueueUpdate(H.dmMsg(7, `ذخیره strangerkey: ${DUMMY}`, 111111111));
    await new Promise((r) => setTimeout(r, 1500));
    check('non-allowlisted DM user is ignored (no reply at all)',
      h.counts() === countsBefore, `counts ${countsBefore} -> ${h.counts()}`);
    const afterStranger = fs.existsSync(secretsFile) ? fs.readFileSync(secretsFile, 'utf8') : '';
    check('non-allowlisted attempt stored NOTHING (no strangerkey label)',
      !afterStranger.includes('strangerkey'));

    // --- /secrets lists labels only ------------------------------------------
    const s3 = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(8, '/secrets'));
    const listed = await h.waitFor(() => h.calls.sendMessage.length > s3
      && h.lastSendText().includes(LABEL), 10000);
    check('/secrets lists the label', listed, `reply=${h.lastSendText().slice(0, 160)}`);
    check('/secrets reply never contains the value',
      !h.lastSendText().includes(DUMMY));
  } finally {
    try { h.child.kill('SIGKILL'); } catch { /* ignore */ }
    await new Promise((res) => setTimeout(res, 300));
    // Delete the dummy store + memory files (dummy value, but leave nothing).
    for (const f of [secretsFile, memoryFile]) { try { fs.unlinkSync(f); } catch { /* ignore */ } }
    check('dummy test store files deleted after the test',
      !fs.existsSync(secretsFile));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
