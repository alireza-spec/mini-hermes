'use strict';
// v6.1 approval gate — gate item 37.
//
// «بدون هیچ محدودیتی ولی با اجازه خودم و تایید خودم» — every
// consequential action proposes FIRST with تایید/لغو and runs ONLY
// on تایید; approval is consumed ONCE (a second تایید does nothing);
// read-only checks need no approval at all.
//
// Harness proof (real server, own stub port):
//  - /clear-memory (consequential: deletes the user's memory) ->
//    confirm card with تایید/لغو; تایید runs it (memory cleared);
//  - the SAME تایید tapped a second time does NOTHING (consumed once);
//  - a fresh proposal + لغو -> nothing happens (memory intact);
//  - a read-only check (/disk) runs immediately with NO confirm card.
// Run: node test/v6.1-approvalgate.js (exit 0 = all pass)
const H = require('./v6.1-harness');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}

(async () => {
  const h = await H.start({ port: 18087, tag: 'approvalgate' });
  try {
    const started = await h.waitForStartup();
    check('bot starts for the approval-gate run', started);

    // Seed some memory: one chat turn, so /memory shows turns > 0.
    h.enqueueUpdate(H.dmMsg(1, 'سلام'));
    await h.waitFor(() => h.calls.sendMessage.length > 0);
    await h.waitForQuiet();
    const memBefore = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(2, '/memory'));
    const memSeen = await h.waitFor(() => h.calls.sendMessage.length > memBefore
      && /حافظه|turns|گفت‌وگو/.test(h.lastSendText()));
    check('seed: /memory shows the conversation (there is something to clear)',
      memSeen, `last=${h.lastSendText().slice(0, 160)}`);

    // --- propose -> تایید -> runs -------------------------------------------
    const s0 = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(3, '/clear-memory'));
    const cardArrived = await h.waitFor(() => !!h.findButtonMessage('confirm:', s0));
    const card = cardArrived ? h.findButtonMessage('confirm:', s0) : null;
    check('consequential action proposes FIRST with a تایید/لغو card',
      !!card, `last=${h.lastSendText().slice(0, 160)}`);
    const yesCb = h.buttonCallback(card, 'تایید');
    const noCb = h.buttonCallback(card, 'لغو');
    check('card carries both تایید and لغو buttons', !!yesCb && !!noCb);

    const editsBefore = h.calls.editMessageText.length;
    const sendsBefore = h.calls.sendMessage.length;
    h.enqueueUpdate(H.callbackUpdate(4, yesCb));
    const ran = await h.waitFor(() => h.calls.editMessageText.length > editsBefore
      && /پاک شد/.test(h.lastEditText()), 10000);
    check('تایید -> the action RUNS (memory cleared, card edited to done)',
      ran, `lastEdit=${h.lastEditText().slice(0, 160)}`);

    // Memory really is gone.
    const m2 = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(5, '/memory'));
    const cleared = await h.waitFor(() => h.calls.sendMessage.length > m2
      && h.lastSendText().includes('<code>0</code> نوبت'));
    check('memory is actually empty after تایید (not just claimed)',
      cleared, `last=${h.lastSendText().slice(0, 200)}`);

    // --- second تایید -> nothing ---------------------------------------------
    const countsBefore = h.counts();
    h.enqueueUpdate(H.callbackUpdate(6, yesCb));
    await new Promise((r) => setTimeout(r, 1500));
    check('second تایید on the same approval does NOTHING (consumed once)',
      h.counts() === countsBefore, `counts ${countsBefore} -> ${h.counts()}`);

    // --- propose -> لغو -> nothing happens ------------------------------------
    // Seed memory again first.
    h.enqueueUpdate(H.dmMsg(7, 'یادداشت: تست لغو'));
    await h.waitFor(() => h.calls.sendMessage.length > m2 + 1);
    await h.waitForQuiet();
    const s1 = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(8, '/clear-memory'));
    const card2Arrived = await h.waitFor(() => !!h.findButtonMessage('confirm:', s1));
    const card2 = card2Arrived ? h.findButtonMessage('confirm:', s1) : null;
    check('second proposal also carries a تایید/لغو card', !!card2);
    const noCb2 = h.buttonCallback(card2, 'لغو');
    const eBefore = h.calls.editMessageText.length;
    h.enqueueUpdate(H.callbackUpdate(9, noCb2));
    const cancelled = await h.waitFor(() => h.calls.editMessageText.length > eBefore
      && /لغو شد/.test(h.lastEditText()), 10000);
    check('لغو -> card edited to «لغو شد»', cancelled, `lastEdit=${h.lastEditText().slice(0, 120)}`);
    const m3 = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(10, '/memory'));
    const intact = await h.waitFor(() => h.calls.sendMessage.length > m3
      && /<code>[1-9][0-9]*<\/code> نوبت/.test(h.lastSendText()));
    check('after لغو the memory is INTACT (turns still counted, nothing ran)',
      intact, `last=${h.lastSendText().slice(0, 200)}`);

    // --- read-only check needs no approval ------------------------------------
    const s2 = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(11, '/disk'));
    const diskOk = await h.waitFor(() => h.calls.sendMessage.length > s2
      && /دیسک|GB|گیگ/.test(h.lastSendText()), 10000);
    check('read-only /disk runs immediately (answer, no confirm card)',
      diskOk, `last=${h.lastSendText().slice(0, 160)}`);
    await h.waitForQuiet();
    check('read-only /disk registered NO confirm card',
      !h.findButtonMessage('confirm:', s2));
  } finally {
    try { h.child.kill('SIGKILL'); } catch { /* ignore */ }
    await new Promise((res) => setTimeout(res, 300));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
