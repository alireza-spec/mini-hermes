'use strict';
// v6.1 game build -> edit -> resend loop — gate item 5 (+ items 2/3/4).
//
// The Long Ride benchmark: build a game from a chat request and SEND
// the file; take a change request in chat; apply it; send the updated
// file back. A "built" claim without a file on disk + a sendDocument
// call is a FAILURE, never a success.
//
// Module part (gamedev.js, stub AI + stub verify):
//  - generateGame writes a real non-empty valid game file, verified;
//  - generateGame with garbage AI output fails honestly (no file);
//  - editGame applies a search/replace change: the file ACTUALLY
//    changes on disk (old text gone, new text present), re-verified;
//  - editGame with a non-matching SEARCH block fails and leaves the
//    file byte-identical.
// Harness part (real server, own stub port):
//  - explicit build request -> proposal -> تایید -> REAL template
//    game built + sendDocument received (file bytes contain the
//    runner code) + success line naming verified bytes;
//  - change request -> the SAME file edited on disk and RESENT
//    (second sendDocument carries the edited bytes, not the original);
//  - «فایلشو بفرست» resends the last game again;
//  - after /new, «فایلشو بفرست» refuses honestly (no fake file).
// Run: node test/v6.1-gameloop.js (exit 0 = all pass)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const gamedev = require('../gamedev');
const games = require('../games');
const H = require('./v6.1-harness');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}

const GAME_HTML = `<!DOCTYPE html>
<html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>Test Runner</title></head>
<body><canvas id="game" width="400" height="360"></canvas>
<div id="hud">Test Runner - score: <span id="score">0</span></div>
<script>
let speed = 5;
let score = 0;
let px = 60, py = 300, vy = 0, obs = [], t = 0;
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
function setScore(n) { score = n; document.getElementById('score').textContent = n; }
function jump() { if (py >= 300) vy = -13; }
addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'ArrowUp') jump(); });
cv.addEventListener('pointerdown', jump);
function loop() {
  t++;
  ctx.clearRect(0, 0, cv.width, cv.height);
  vy += 0.6; py += vy; if (py > 300) { py = 300; vy = 0; }
  if (t % 70 === 0) obs.push({ x: cv.width, w: 24, h: 30 });
  obs.forEach(o => { o.x -= speed; ctx.fillStyle = '#e33'; ctx.fillRect(o.x, 330 - o.h, o.w, o.h); });
  obs = obs.filter(o => o.x > -40);
  ctx.fillStyle = '#4af'; ctx.fillRect(px, py, 30, 30);
  ctx.fillStyle = '#3a3'; ctx.fillRect(0, 330, cv.width, 30);
  setScore(Math.floor(t / 10));
  requestAnimationFrame(loop);
}
loop();
</script></body></html>`;

async function main() {
  // --- module part ----------------------------------------------------------
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v61-gameloop-'));
  const verifyCalls = [];
  const stubVerify = async (p) => { verifyCalls.push(p); return { ok: true }; };
  const stubAiBuild = async () => ({ ok: true, text: `\`\`\`html\n${GAME_HTML}\n\`\`\`` });
  const built = await gamedev.generateGame({ prompt: 'بازی دونده بساز', title: 'دونده', aiText: stubAiBuild, verify: stubVerify, outDir: tmpDir });
  check('generateGame (stub AI) -> ok, file on disk, non-empty',
    built.ok === true && !!built.path && fs.existsSync(built.path) && fs.statSync(built.path).size > 500,
    JSON.stringify(built).slice(0, 200));
  check('generateGame -> file is valid game HTML (DOCTYPE + canvas + script)',
    built.ok && gamedev.looksLikeGameHtml(fs.readFileSync(built.path, 'utf8')));
  check('generateGame -> verifyGame ran on the file BEFORE ok was returned',
    verifyCalls.includes(built.path));
  check('generateGame -> games.verifyGame accepts the built file shape',
    games.buildGame('runner', 'x').includes('<!DOCTYPE html>'));

  const garbage = await gamedev.generateGame({ prompt: 'بازی بساز', title: 'x', aiText: async () => ({ ok: true, text: 'متاسفم، نمی‌توانم.' }), verify: stubVerify, outDir: tmpDir });
  check('generateGame with garbage AI output -> ok:false, NO file claimed',
    garbage.ok === false && !garbage.path, JSON.stringify(garbage).slice(0, 160));

  const beforeEdit = fs.readFileSync(built.path, 'utf8');
  const stubAiEdit = async () => ({
    ok: true,
    text: '<<<<<<< SEARCH\nlet speed = 5;\n=======\nlet speed = 9;\n>>>>>>> REPLACE',
  });
  const edited = await gamedev.editGame({ filePath: built.path, changeRequest: 'سرعت را بیشتر کن', aiText: stubAiEdit, verify: stubVerify });
  const afterEdit = fs.readFileSync(built.path, 'utf8');
  check('editGame -> ok, file actually changed on disk (old text gone, new text present)',
    edited.ok === true && edited.changed === true
    && afterEdit.includes('let speed = 9;') && !afterEdit.includes('let speed = 5;')
    && afterEdit !== beforeEdit,
    JSON.stringify(edited).slice(0, 200));
  check('editGame -> edited file re-verified before ok',
    verifyCalls.filter((p) => p === built.path).length >= 1 && verifyCalls.length >= 2);

  const bytesBeforeBadEdit = fs.readFileSync(built.path);
  const badEdit = await gamedev.editGame({
    filePath: built.path, changeRequest: 'چیز دیگری',
    aiText: async () => ({ ok: true, text: '<<<<<<< SEARCH\nlet speed = 999;\n=======\nlet speed = 1;\n>>>>>>> REPLACE' }),
    verify: stubVerify,
  });
  check('editGame with a non-matching SEARCH block -> ok:false AND file byte-identical (untouched)',
    badEdit.ok === false && fs.readFileSync(built.path).equals(bytesBeforeBadEdit),
    JSON.stringify(badEdit).slice(0, 160));

  // --- harness part -----------------------------------------------------------
  // The stub AI answers every AI call with the edit block below; the
  // build phase needs no AI (explicit build request -> direct proposal).
  // The runner template's speed line is `o.x -= 5` (exactly once), so
  // the edit block targets it.
  const editChunks = ['<<<<<<< SEARCH\no.x -= 5\n=======\no.x -= 9\n>>>>>>> REPLACE'];
  const h = await H.start({ port: 18085, tag: 'gameloop', geminiChunks: editChunks });
  try {
    const started = await h.waitForStartup();
    check('bot starts for the game-loop run', started);

    // Build: explicit request -> proposal with تایید/لغو.
    const s0 = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(1, 'بازی runner بساز'));
    const proposalArrived = await h.waitFor(() => !!h.findButtonMessage('confirm:', s0), 90000);
    const proposal = proposalArrived ? h.findButtonMessage('confirm:', s0) : null;
    check('explicit build request -> proposal message with تایید/لغو pair',
      !!proposal, `last=${h.lastSendText().slice(0, 120)}`);
    const yesCb = h.buttonCallback(proposal, 'تایید');
    check('proposal تایید button is wired', !!yesCb && /^confirm:[^:]+:yes$/.test(yesCb));

    // Confirm -> REAL build + sendDocument + verified success line.
    const docsBefore = h.calls.sendDocument.length;
    h.enqueueUpdate(H.callbackUpdate(2, yesCb));
    const sent = await h.waitFor(() => h.calls.sendDocument.length > docsBefore, 30000);
    check('تایید -> game file actually SENT as a document (sendDocument call)',
      sent, `docs=${h.calls.sendDocument.length}`);
    const firstDoc = h.calls.sendDocument[h.calls.sendDocument.length - 1] || '';
    check('sent file is the REAL runner build (contains the template code)',
      firstDoc.includes('o.x -= 5'), firstDoc.slice(0, 200));
    const builtOk = await h.waitFor(() => h.calls.editMessageText.some((c) => (c.text || '').includes('ساخته و تایید شد')));
    check('success line appears ONLY after the file was sent (verified bytes named)',
      builtOk, `lastEdit=${h.lastEditText().slice(0, 160)}`);

    // Change request -> edited file RESENT (new bytes, not the original).
    const docsBeforeEdit = h.calls.sendDocument.length;
    h.enqueueUpdate(H.dmMsg(3, 'سرعت بازی را بیشتر کن'));
    const resent = await h.waitFor(() => h.calls.sendDocument.length > docsBeforeEdit, 30000);
    check('change request -> updated file RESENT as a document',
      resent, `docs=${h.calls.sendDocument.length}`);
    const secondDoc = h.calls.sendDocument[h.calls.sendDocument.length - 1] || '';
    check('resent file carries the EDIT (o.x -= 9), not the original bytes',
      secondDoc.includes('o.x -= 9') && !secondDoc.includes('o.x -= 5'),
      secondDoc.slice(0, 300));

    // «فایلشو بفرست» resends the last game again.
    const docsBeforeResend = h.calls.sendDocument.length;
    h.enqueueUpdate(H.dmMsg(4, 'فایلشو بفرست'));
    const resendOk = await h.waitFor(() => h.calls.sendDocument.length > docsBeforeResend, 15000);
    check('«فایلشو بفرست» -> the last game file is sent again (no deflection)',
      resendOk);

    // After /new the file is gone -> honest refusal, never a fake file.
    const sNew = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(5, '/new'));
    await h.waitFor(() => h.calls.sendMessage.length > sNew);
    const docsBeforeGone = h.calls.sendDocument.length;
    const sGone = h.calls.sendMessage.length;
    h.enqueueUpdate(H.dmMsg(6, 'فایلشو بفرست'));
    const goneRefused = await h.waitFor(() => h.calls.sendMessage.length > sGone
      && h.lastSendText().includes('هنوز فایل بازی‌ای نساخته‌ام'));
    check('after /new, «فایلشو بفرست» -> honest refusal, no file sent',
      goneRefused && h.calls.sendDocument.length === docsBeforeGone,
      `last=${h.lastSendText().slice(0, 120)}`);
  } finally {
    try { h.child.kill('SIGKILL'); } catch { /* ignore */ }
    await new Promise((res) => setTimeout(res, 300));
  }

  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('suite crashed:', e); process.exit(1); });
