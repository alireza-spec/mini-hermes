// games.js — Mini-Hermes v3 game building.
// Real templates the bot can generate AND verify: single-file HTML5
// games (Canvas 2D and Three.js/WebGL 3D) and multi-file web game
// projects. Genre starters: platformer, racer, puzzle, shooter,
// runner, simulation, backgammon — each with a real game loop, input handling,
// scoring and sound hooks (WebAudio beeps, no external assets).
//
// CROSS-DEVICE HONESTY (README + bot replies): the bot builds WEB
// games that run in any browser on any processor/device (phone, PC,
// tablet) — that is the real cross-device route. Native per-processor
// builds (ARM/x86 binaries, Android APKs, console) are NOT produced;
// if asked, the bot says so plainly and offers the web version.
//
// VERIFICATION (anti-fake rule): every generated game is verified
// before the bot claims it is done — JS syntax check (node --check
// on the extracted script, or on the whole file for single-file
// games via a temp .js extract) plus a headless-browser smoke test
// (page loads, no console errors). verifyGame() returns the REAL
// result; the bot reports it, never a claimed pass.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { verifyFile, createReceipt } = require('./work');
const mocks = require('./mocks'); // v5: smoke-test mock gated behind MINI_HERMES_TEST_MOCKS=1

const GENRES_2D = ['platformer', 'racer', 'puzzle', 'shooter', 'runner', 'simulation', 'backgammon'];
const GENRES_3D = ['racer3d', 'shooter3d', 'runner3d', 'simulation3d'];

function escHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function gameShell(title, bodyHtml, script) {
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)}</title>
<style>
  body { margin: 0; background: #111; color: #eee; font-family: sans-serif; text-align: center; }
  canvas { background: #222; max-width: 100%; touch-action: none; }
  #hud { padding: 8px; font-size: 18px; }
  button { font-size: 18px; padding: 8px 18px; margin: 4px; }
</style>
</head>
<body>
<div id="hud">${escHtml(title)} — امتیاز: <span id="score">0</span></div>
${bodyHtml}
<script>
${script}
</script>
</body>
</html>
`;
}

// Backgammon aliases: 'takhte' / 'takhtehnard' / 'تخته‌نرد' all mean backgammon.
function normalizeGenre(g) {
  const s = String(g || '').toLowerCase().trim();
  if (s === 'backgammon' || s === 'takhte' || s === 'takhtehnard' ||
      s === 'takhte nard' || s === 'takhteh nard' || s === 'takhtehnard' ||
      s === 'تخته‌نرد' || s === 'تخته نرد' || s === 'تختهنرد') return 'backgammon';
  return s;
}

function script2D(genre) {
  if (normalizeGenre(genre) === 'backgammon') return scriptBackgammon();
  const common = `
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
let score = 0, running = true;
function setScore(n) { score = n; document.getElementById('score').textContent = n; }
function beep(f) { try { const a = new (window.AudioContext || window.webkitAudioContext)(); const o = a.createOscillator(); o.frequency.value = f || 440; o.connect(a.destination); o.start(); o.stop(a.currentTime + 0.08); } catch (e) {} }
const keys = {};
addEventListener('keydown', e => { keys[e.key] = true; if (e.key === ' ') e.preventDefault(); });
addEventListener('keyup', e => { keys[e.key] = false; });
`;
  if (genre === 'runner') {
    return common + `
let px = 60, py = 300, vy = 0, obs = [], t = 0;
function jump() { if (py >= 300) vy = -13; }
addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'ArrowUp') jump(); });
cv.addEventListener('pointerdown', jump);
function loop() {
  if (!running) return;
  t++;
  ctx.clearRect(0, 0, cv.width, cv.height);
  vy += 0.6; py += vy; if (py > 300) { py = 300; vy = 0; }
  if (t % 70 === 0) obs.push({ x: cv.width, w: 24, h: 30 + Math.random() * 30 });
  obs.forEach(o => { o.x -= 5; ctx.fillStyle = '#e33'; ctx.fillRect(o.x, 330 - o.h, o.w, o.h); if (o.x < px + 30 && o.x + o.w > px && py + 30 > 330 - o.h) { running = false; document.getElementById('hud').textContent = 'پایان! امتیاز: ' + score; } });
  obs = obs.filter(o => o.x > -40);
  ctx.fillStyle = '#4af'; ctx.fillRect(px, py, 30, 30);
  ctx.fillStyle = '#3a3'; ctx.fillRect(0, 330, cv.width, 30);
  setScore(Math.floor(t / 10));
  requestAnimationFrame(loop);
}
loop();
`;
  }
  if (genre === 'shooter') {
    return common + `
let sx = 200, shots = [], foes = [], t = 0;
function loop() {
  if (!running) return;
  t++;
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (keys['ArrowLeft'] || keys['a']) sx -= 6;
  if (keys['ArrowRight'] || keys['d']) sx += 6;
  sx = Math.max(10, Math.min(cv.width - 40, sx));
  if ((keys[' '] || keys['ArrowUp']) && t % 12 === 0) { shots.push({ x: sx + 15, y: 320 }); beep(880); }
  if (t % 50 === 0) foes.push({ x: Math.random() * (cv.width - 30), y: 0 });
  shots.forEach(s => { s.y -= 9; ctx.fillStyle = '#ff0'; ctx.fillRect(s.x, s.y, 4, 12); });
  foes.forEach(f => { f.y += 2; ctx.fillStyle = '#e33'; ctx.fillRect(f.x, f.y, 30, 30); shots.forEach(s => { if (s.x > f.x && s.x < f.x + 30 && s.y > f.y && s.y < f.y + 30) { f.y = 999; s.y = -99; setScore(score + 10); beep(660); } }); });
  shots = shots.filter(s => s.y > -20); foes = foes.filter(f => f.y < 400);
  ctx.fillStyle = '#4af'; ctx.fillRect(sx, 320, 30, 30);
  requestAnimationFrame(loop);
}
loop();
`;
  }
  if (genre === 'puzzle') {
    return common + `
const N = 4, tiles = [];
for (let i = 1; i < 16; i++) tiles.push(i);
tiles.push(0);
function draw() {
  ctx.clearRect(0, 0, cv.width, cv.height);
  tiles.forEach((v, i) => {
    const x = (i % N) * 100, y = Math.floor(i / N) * 100;
    if (!v) return;
    ctx.fillStyle = '#36c'; ctx.fillRect(x + 4, y + 4, 92, 92);
    ctx.fillStyle = '#fff'; ctx.font = '40px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(String(v), x + 50, y + 62);
  });
}
cv.addEventListener('click', e => {
  const r = cv.getBoundingClientRect();
  const cx = Math.floor((e.clientX - r.left) / 100), cy = Math.floor((e.clientY - r.top) / 100);
  const i = cy * N + cx, z = tiles.indexOf(0);
  const zi = Math.floor(z / N), zx = z % N;
  if (Math.abs(zi - cy) + Math.abs(zx - cx) === 1) { tiles[z] = tiles[i]; tiles[i] = 0; setScore(score + 1); beep(520); draw(); }
});
draw();
`;
  }
  if (genre === 'racer') {
    return common + `
let carX = 200, road = 0, t = 0, others = [];
function loop() {
  if (!running) return;
  t++;
  ctx.clearRect(0, 0, cv.width, cv.height);
  road += 8;
  ctx.fillStyle = '#333'; ctx.fillRect(100, 0, 200, 360);
  ctx.fillStyle = '#ff0';
  for (let y = -40 + (road % 80); y < 360; y += 80) ctx.fillRect(198, y, 4, 40);
  if (keys['ArrowLeft'] || keys['a']) carX -= 6;
  if (keys['ArrowRight'] || keys['d']) carX += 6;
  carX = Math.max(105, Math.min(295, carX));
  if (t % 60 === 0) others.push({ x: 110 + Math.random() * 180, y: -60 });
  others.forEach(o => { o.y += 5; ctx.fillStyle = '#e33'; ctx.fillRect(o.x, o.y, 30, 50); if (Math.abs(o.x - carX) < 30 && Math.abs(o.y - 300) < 50) { running = false; document.getElementById('hud').textContent = 'تصادف! امتیاز: ' + score; } });
  others = others.filter(o => o.y < 420);
  ctx.fillStyle = '#4af'; ctx.fillRect(carX, 300, 30, 50);
  setScore(Math.floor(t / 10));
  requestAnimationFrame(loop);
}
loop();
`;
  }
  if (genre === 'platformer') {
    return common + `
let px = 40, py = 260, vx = 0, vy = 0, t = 0;
const plats = [{ x: 0, y: 320, w: 400, h: 40 }, { x: 220, y: 240, w: 120, h: 16 }, { x: 60, y: 170, w: 120, h: 16 }];
const coins = [{ x: 260, y: 210, got: false }, { x: 100, y: 140, got: false }];
function loop() {
  if (!running) return;
  t++;
  ctx.clearRect(0, 0, cv.width, cv.height);
  vx = (keys['ArrowRight'] || keys['d'] ? 4 : 0) - (keys['ArrowLeft'] || keys['a'] ? 4 : 0);
  if ((keys[' '] || keys['ArrowUp']) && py >= 318) vy = -12;
  vy += 0.6; px += vx; py += vy;
  plats.forEach(p => { ctx.fillStyle = '#3a3'; ctx.fillRect(p.x, p.y, p.w, p.h); if (px + 24 > p.x && px < p.x + p.w && py + 24 > p.y && py + 24 < p.y + 20 && vy >= 0) { py = p.y - 24; vy = 0; } });
  if (py > 320) { py = 320; vy = 0; }
  coins.forEach(c => { if (!c.got) { ctx.fillStyle = '#ff0'; ctx.beginPath(); ctx.arc(c.x, c.y, 10, 0, 7); ctx.fill(); if (Math.abs(px + 12 - c.x) < 24 && Math.abs(py + 12 - c.y) < 24) { c.got = true; setScore(score + 10); beep(990); } } });
  ctx.fillStyle = '#4af'; ctx.fillRect(px, py, 24, 24);
  requestAnimationFrame(loop);
}
loop();
`;
  }
  // simulation (default 2D): a tiny garden/farm clicker with a loop.
  return common + `
let coins2 = 0, plants = [];
cv.addEventListener('click', e => {
  const r = cv.getBoundingClientRect();
  plants.push({ x: e.clientX - r.left, y: e.clientY - r.top, g: 0 });
  beep(440);
});
function loop() {
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = '#2a2'; ctx.fillRect(0, 0, cv.width, cv.height);
  plants.forEach(p => { p.g = Math.min(30, p.g + 0.05); ctx.fillStyle = '#4c4'; ctx.fillRect(p.x - 3, p.y - p.g, 6, p.g); ctx.fillStyle = '#ff0'; ctx.beginPath(); ctx.arc(p.x, p.y - p.g - 6, 8, 0, 7); ctx.fill(); });
  if (plants.length) setScore(plants.length * 5 + Math.floor(plants.reduce((a, p) => a + p.g, 0)));
  requestAnimationFrame(loop);
}
loop();
`;
}

// --- Backgammon (تخته‌نرد) -------------------------------------------------
// Real 2-player backgammon vs the computer: 24 points, 15 checkers per
// side, dice roll (doubles = 4 moves), legal move generation including
// hitting a blot, entering from the bar, bearing off, and passing the
// turn when no move is possible. The computer picks a legal move with a
// simple heuristic: prefer hitting a blot, then making a point, then
// bearing off, then advancing the back checkers. Canvas 2D board,
// click/tap to select a checker and a destination, Persian UI labels.
// Board model: points[0..23], index 0 = point 1, index 23 = point 24.
// YOU (white) move toward decreasing index and bear off from 0..5;
// CPU (black) moves toward increasing index and bears off from 18..23.
// A move is { from, to, die, hit, off } — from -1 = enter from the bar,
// to -2 = bear off.
function scriptBackgammon() {
  return `
var cv = document.getElementById('game');
var ctx = cv.getContext('2d');
var turnEl = document.getElementById('turn');
var diceEl = document.getElementById('dice');
var msgEl = document.getElementById('msg');
var offEl = document.getElementById('offinfo');
var rollBtn = document.getElementById('rollBtn');
var newBtn = document.getElementById('newBtn');
var YOU = 0, CPU = 1;
var points = [], bar = [0, 0], off = [0, 0];
var turn = YOU, dice = [], rolled = false, selected = null, over = false;
var PW = 48, X0 = 10, BARX = 298, BARW = 44;

function setup() {
  points = [];
  var i;
  for (i = 0; i < 24; i++) points.push({ n: 0, p: null });
  points[23] = { n: 2, p: YOU };
  points[12] = { n: 5, p: YOU };
  points[7] = { n: 3, p: YOU };
  points[5] = { n: 5, p: YOU };
  points[0] = { n: 2, p: CPU };
  points[11] = { n: 5, p: CPU };
  points[16] = { n: 3, p: CPU };
  points[18] = { n: 5, p: CPU };
  bar = [0, 0]; off = [0, 0];
  turn = YOU; dice = []; rolled = false; selected = null; over = false;
}

function setMsg(t) { if (msgEl) msgEl.textContent = t; }

function updateInfo() {
  if (turnEl) turnEl.textContent = over ? 'پایان بازی' : (turn === YOU ? 'نوبت تو' : 'نوبت کامپیوتر');
  if (diceEl) diceEl.textContent = dice.length ? ('تاس‌ها: ' + dice.join(' و ')) : 'تاس‌ها: —';
  if (offEl) offEl.textContent = 'مهره‌های خارج‌شده — تو: ' + off[YOU] + '، کامپیوتر: ' + off[CPU];
  var sc = document.getElementById('score');
  if (sc) sc.textContent = off[YOU];
  if (rollBtn) rollBtn.disabled = over || turn !== YOU || rolled;
}

// All of a player's checkers are in the home board (and none on the bar).
function homeAll(player) {
  if (bar[player] > 0) return false;
  var i, pt;
  for (i = 0; i < 24; i++) {
    pt = points[i];
    if (pt.p !== player || pt.n === 0) continue;
    if (player === YOU && i > 5) return false;
    if (player === CPU && i < 18) return false;
  }
  return true;
}

// Bear off: exact die, or a higher die when no checker sits on a
// higher point inside the home board.
function isBearOffMove(i, d, player) {
  if (!homeAll(player)) return false;
  var dist = player === YOU ? i + 1 : 24 - i;
  if (d === dist) return true;
  if (d > dist) {
    var j;
    if (player === YOU) { for (j = i + 1; j <= 5; j++) if (points[j].p === YOU && points[j].n > 0) return false; }
    else { for (j = 18; j < i; j++) if (points[j].p === CPU && points[j].n > 0) return false; }
    return true;
  }
  return false;
}

// Raw legal moves for the given dice (no both-dice preference filter).
// A destination is open when empty, own, or a single opposing blot.
function rawMoves(player, diceArr) {
  var dir = player === YOU ? -1 : 1;
  var vals = [], i, j, d, dest, pt, t;
  for (i = 0; i < diceArr.length; i++) if (vals.indexOf(diceArr[i]) === -1) vals.push(diceArr[i]);
  var all = [];
  if (bar[player] > 0) {
    // On the bar: must enter first; no other checker may move.
    for (i = 0; i < vals.length; i++) {
      d = vals[i];
      dest = player === YOU ? 24 - d : d - 1;
      pt = points[dest];
      if (pt.p === null || pt.p === player || pt.n === 1) all.push({ from: -1, to: dest, die: d, hit: pt.p !== null && pt.p !== player });
    }
    return all;
  }
  for (i = 0; i < 24; i++) {
    pt = points[i];
    if (pt.p === null || pt.p !== player || pt.n === 0) continue;
    for (j = 0; j < vals.length; j++) {
      d = vals[j];
      dest = i + dir * d;
      if (dest < 0 || dest > 23) {
        if (isBearOffMove(i, d, player)) all.push({ from: i, to: -2, die: d, hit: false, off: true });
        continue;
      }
      t = points[dest];
      if (t.p === null || t.p === player || t.n === 1) all.push({ from: i, to: dest, die: d, hit: t.p !== null && t.p !== player });
    }
  }
  return all;
}

function saveState() {
  return JSON.stringify({ points: points, bar: bar, off: off, dice: dice });
}
function restoreState(s) {
  var o = JSON.parse(s);
  points = o.points; bar = o.bar; off = o.off; dice = o.dice;
}

// Legal moves with the current dice. When both dice can be played, a
// move that leaves the other die playable is preferred (both-dice rule);
// if no move leaves a playable die, any single-die move is allowed.
function legalMoves(player) {
  var all = rawMoves(player, dice);
  if (!all.length || dice.length < 2) return all;
  var usable = [], i, m, saved, rest;
  for (i = 0; i < all.length; i++) {
    m = all[i];
    saved = saveState();
    applyMoveRaw(m, player);
    rest = rawMoves(player, dice);
    restoreState(saved);
    if (rest.length) usable.push(m);
  }
  return usable.length ? usable : all;
}

function applyMoveRaw(m, player) {
  var opp = 1 - player;
  if (m.from === -1) { bar[player]--; }
  else { points[m.from].n--; if (points[m.from].n === 0) points[m.from].p = null; }
  if (m.to === -2) { off[player]++; }
  else {
    var t = points[m.to];
    if (t.p === opp && t.n === 1) { t.n = 0; t.p = null; bar[opp]++; }
    if (t.n === 0) t.p = player;
    t.n++;
  }
  var di = dice.indexOf(m.die);
  if (di >= 0) dice.splice(di, 1);
}

function checkWin() {
  if (off[YOU] === 15) { over = true; setMsg('تو بردی! تبریک'); return true; }
  if (off[CPU] === 15) { over = true; setMsg('کامپیوتر برد — دوباره تلاش کن'); return true; }
  return false;
}

function applyMove(m, player) {
  applyMoveRaw(m, player);
  checkWin();
}

// Computer AI: prefer hitting a blot, then making a point, then bearing
// off, then entering from the bar, then advancing the back checkers.
function scoreMove(m, player) {
  var s = Math.random() * 2;
  if (m.hit) s += 50;
  if (m.off) s += 30;
  if (m.from === -1) s += 15;
  if (m.to >= 0) {
    var t = points[m.to];
    if (t.p === player && t.n === 1) s += 20;
    if (player === CPU && m.from >= 0 && m.from < 6) s += 10;
    if (player === YOU && m.from >= 18) s += 10;
    if (t.n === 0) s -= 2;
  }
  return s;
}
function aiChoose() {
  var moves = legalMoves(CPU);
  if (!moves.length) return null;
  var best = moves[0], bestScore = -1e9, i, s;
  for (i = 0; i < moves.length; i++) {
    s = scoreMove(moves[i], CPU);
    if (s > bestScore) { bestScore = s; best = moves[i]; }
  }
  return best;
}

// Dice roll: doubles give four moves of the same value.
function rollDice() {
  if (over || rolled) return;
  var d1 = 1 + Math.floor(Math.random() * 6);
  var d2 = 1 + Math.floor(Math.random() * 6);
  dice = d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
  rolled = true;
  setMsg('');
  updateInfo();
  draw();
  if (!legalMoves(turn).length) {
    setMsg('حرکتی نیست — نوبت می‌گذرد');
    setTimeout(endTurn, 1200);
  }
}

function endTurn() {
  if (over) return;
  dice = []; rolled = false; selected = null;
  turn = 1 - turn;
  updateInfo(); draw();
  if (turn === CPU) setTimeout(cpuStep, 700);
}

function cpuStep() {
  if (over) return;
  if (!rolled) {
    rollDice();
    if (over) return;
    if (!legalMoves(CPU).length) return; // rollDice already scheduled endTurn
    setTimeout(cpuStep, 700);
    return;
  }
  var m = aiChoose();
  if (!m) { endTurn(); return; }
  applyMove(m, CPU);
  updateInfo(); draw();
  if (over) return;
  if (!dice.length) { setTimeout(endTurn, 600); return; }
  if (!legalMoves(CPU).length) { setMsg('کامپیوتر حرکتی ندارد — نوبت تو'); setTimeout(endTurn, 900); return; }
  setTimeout(cpuStep, 700);
}

function afterPlayerMove() {
  selected = null;
  updateInfo(); draw();
  if (over) return;
  if (!dice.length) { setTimeout(endTurn, 500); return; }
  if (!legalMoves(YOU).length) { setMsg('با تاس باقی‌مانده حرکتی نیست — نوبت می‌گذرد'); setTimeout(endTurn, 1000); }
}

function pointCol(idx) {
  if (idx >= 12) return idx - 12;
  return 11 - idx;
}
function pointX(idx) {
  var col = pointCol(idx);
  if (col < 6) return X0 + col * PW + PW / 2;
  return BARX + BARW + (col - 6) * PW + PW / 2;
}
function pointAt(x, y) {
  if (x >= BARX && x < BARX + BARW && y > 200 && y < 280) return { type: 'bar' };
  var col;
  if (x >= X0 && x < X0 + 6 * PW) col = Math.floor((x - X0) / PW);
  else if (x >= BARX + BARW && x < BARX + BARW + 6 * PW) col = 6 + Math.floor((x - BARX - BARW) / PW);
  else return null;
  if (y >= 10 && y < 240) {
    if (col < 6) return { type: 'point', idx: 12 + col };
    return { type: 'point', idx: 18 + (col - 6) };
  }
  if (y >= 240 && y <= 470) {
    if (col < 6) return { type: 'point', idx: 11 - col };
    return { type: 'point', idx: 5 - (col - 6) };
  }
  return null;
}

function onBoardClick(e) {
  if (over || turn !== YOU || !rolled) return;
  var r = cv.getBoundingClientRect();
  var x = (e.clientX - r.left) * (cv.width / r.width);
  var y = (e.clientY - r.top) * (cv.height / r.height);
  var loc = pointAt(x, y);
  if (!loc) { selected = null; draw(); return; }
  var moves = legalMoves(YOU), i, has, m;
  if (selected === null) {
    if (loc.type === 'bar') {
      if (bar[YOU] > 0) { selected = { from: -1 }; draw(); }
      return;
    }
    var pt = points[loc.idx];
    if (pt.p === YOU && pt.n > 0) {
      has = false;
      for (i = 0; i < moves.length; i++) if (moves[i].from === loc.idx) has = true;
      if (has) {
        selected = { from: loc.idx };
        var canOff = false, i4;
        for (i4 = 0; i4 < moves.length; i4++) if (moves[i4].from === loc.idx && moves[i4].to === -2) canOff = true;
        setMsg(canOff ? 'برای بیرون بردن این مهره، دوباره روی آن بزن' : '');
        draw();
      }
    }
    return;
  }
  // A checker is selected. Tapping it again bears it off when possible.
  if (loc.type === 'point' && loc.idx === selected.from) {
    var offM = null, i5;
    for (i5 = 0; i5 < moves.length; i5++) if (moves[i5].from === selected.from && moves[i5].to === -2) { offM = moves[i5]; break; }
    if (offM) { applyMove(offM, YOU); afterPlayerMove(); return; }
  }
  var dest = loc.type === 'bar' ? -99 : loc.idx;
  m = null;
  for (i = 0; i < moves.length; i++) {
    if (moves[i].from === selected.from && moves[i].to === dest) { m = moves[i]; break; }
  }
  if (m) { applyMove(m, YOU); afterPlayerMove(); return; }
  // Otherwise reselect another movable checker, or deselect.
  if (loc.type === 'point') {
    var pt2 = points[loc.idx];
    if (pt2.p === YOU && pt2.n > 0) {
      has = false;
      for (i = 0; i < moves.length; i++) if (moves[i].from === loc.idx) has = true;
      if (has) { selected = { from: loc.idx }; setMsg(''); draw(); return; }
    }
  }
  if (loc.type === 'bar' && bar[YOU] > 0) { selected = { from: -1 }; draw(); return; }
  selected = null; draw();
}

function drawChecker(x, y, p) {
  ctx.beginPath();
  ctx.arc(x, y, 19, 0, 7);
  ctx.fillStyle = p === YOU ? '#f8f4e8' : '#2b2b2b';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = p === YOU ? '#999' : '#000';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 12, 0, 7);
  ctx.strokeStyle = p === YOU ? '#ccc' : '#555';
  ctx.stroke();
}

function draw() {
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = '#8b5a2b';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = '#f0d9a8';
  ctx.fillRect(6, 6, cv.width - 12, cv.height - 12);
  ctx.fillStyle = '#8b5a2b';
  ctx.fillRect(BARX, 10, BARW, 460);
  var i, k, cx, top;
  for (i = 0; i < 24; i++) {
    cx = pointX(i);
    top = i >= 12;
    ctx.fillStyle = (pointCol(i) % 2 === 0) ? '#7a4a21' : '#e8c88a';
    ctx.beginPath();
    if (top) { ctx.moveTo(cx - PW / 2 + 2, 10); ctx.lineTo(cx + PW / 2 - 2, 10); ctx.lineTo(cx, 180); }
    else { ctx.moveTo(cx - PW / 2 + 2, 470); ctx.lineTo(cx + PW / 2 - 2, 470); ctx.lineTo(cx, 300); }
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#666';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  for (i = 0; i < 24; i++) ctx.fillText(String(i + 1), pointX(i), i >= 12 ? 200 : 282);
  // Checkers.
  for (i = 0; i < 24; i++) {
    var pt = points[i];
    if (!pt.n) continue;
    top = i >= 12;
    var show = Math.min(pt.n, 5);
    for (k = 0; k < show; k++) {
      var cy = top ? 28 + k * 36 : 452 - k * 36;
      drawChecker(pointX(i), cy, pt.p);
    }
    if (pt.n > 5) {
      ctx.fillStyle = '#000';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(pt.n), pointX(i), top ? 28 + 5 * 36 : 452 - 5 * 36);
    }
  }
  // Bar checkers.
  for (k = 0; k < Math.min(bar[YOU], 4); k++) drawChecker(BARX + BARW / 2, 205 + k * 22, YOU);
  for (k = 0; k < Math.min(bar[CPU], 4); k++) drawChecker(BARX + BARW / 2, 275 - k * 22, CPU);
  // Selection highlight + legal destination markers.
  if (selected !== null) {
    var moves = legalMoves(YOU);
    ctx.strokeStyle = '#ffd700';
    ctx.lineWidth = 3;
    if (selected.from === -1) {
      ctx.beginPath(); ctx.arc(BARX + BARW / 2, 205, 22, 0, 7); ctx.stroke();
    } else {
      var sp = points[selected.from];
      var sy = selected.from >= 12 ? 28 + (Math.min(sp.n, 5) - 1) * 36 : 452 - (Math.min(sp.n, 5) - 1) * 36;
      ctx.beginPath(); ctx.arc(pointX(selected.from), sy, 22, 0, 7); ctx.stroke();
    }
    ctx.fillStyle = '#ffd700';
    for (i = 0; i < moves.length; i++) {
      if (moves[i].from !== selected.from || moves[i].to < 0) continue;
      var dt = points[moves[i].to];
      var dy = moves[i].to >= 12 ? 28 + Math.min(dt.n, 4) * 36 : 452 - Math.min(dt.n, 4) * 36;
      ctx.beginPath(); ctx.arc(pointX(moves[i].to), dy, 7, 0, 7); ctx.fill();
    }
  }
}

if (cv) cv.addEventListener('click', onBoardClick);
if (rollBtn) rollBtn.addEventListener('click', function () { if (turn === YOU && !rolled) rollDice(); });
if (newBtn) newBtn.addEventListener('click', function () { setup(); updateInfo(); draw(); setMsg('بازی جدید — نوبت تو'); });
setup();
updateInfo();
draw();

// Test hook: live state + rules for the v4.1 test (vm harness).
window.__backgammon = {
  setup: setup, rawMoves: rawMoves, legalMoves: legalMoves,
  applyMove: applyMove, aiChoose: aiChoose, rollDice: rollDice,
  homeAll: homeAll, isBearOffMove: isBearOffMove,
  state: function () { return { points: points, bar: bar, off: off, dice: dice, turn: turn, over: over }; },
  setDice: function (d) { dice = d; }
};
`;
}

function script3D(genre) {
  // Real Three.js scene (CDN import map). The smoke test loads it
  // headless; if the CDN is unreachable the test reports it honestly.
  return `
import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js';
const cv = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
renderer.setSize(400, 360);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
const camera = new THREE.PerspectiveCamera(60, 400 / 360, 0.1, 100);
camera.position.set(0, 4, 8);
camera.lookAt(0, 0, 0);
scene.add(new THREE.AmbientLight(0xffffff, 0.8));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(5, 10, 5);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x3a7d3a }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const player = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x3366ff }));
player.position.y = 0.5;
scene.add(player);
const foes = [];
for (let i = 0; i < 5; i++) {
  const f = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 16), new THREE.MeshStandardMaterial({ color: 0xee3333 }));
  f.position.set(-6 + i * 3, 0.5, -6 - i);
  scene.add(f); foes.push(f);
}
let score = 0;
const keys = {};
addEventListener('keydown', e => { keys[e.key] = true; });
addEventListener('keyup', e => { keys[e.key] = false; });
function setScore(n) { score = n; document.getElementById('score').textContent = n; }
let t = 0;
function loop() {
  t++;
  if (keys['ArrowLeft'] || keys['a']) player.position.x -= 0.12;
  if (keys['ArrowRight'] || keys['d']) player.position.x += 0.12;
  if (keys['ArrowUp'] || keys['w']) player.position.z -= 0.12;
  if (keys['ArrowDown'] || keys['s']) player.position.z += 0.12;
  player.position.x = Math.max(-9, Math.min(9, player.position.x));
  player.position.z = Math.max(-9, Math.min(9, player.position.z));
  foes.forEach(f => { f.rotation.y += 0.03; if (f.position.distanceTo(player.position) < 1.1) { f.position.set(-9 + Math.random() * 18, 0.5, -9); setScore(score + 10); } });
  setScore(Math.floor(t / 30) + score % 10);
  camera.position.x = player.position.x * 0.5;
  camera.lookAt(player.position.x, 0, player.position.z);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
loop();
`;
}

function buildGame(genre, title) {
  const g = normalizeGenre(genre || 'runner');
  const t = title || `بازی ${g}`;
  if (g === 'backgammon') {
    return gameShell(t,
      '<canvas id="game" width="640" height="480"></canvas>' +
      '<div id="bginfo"><div id="turn">نوبت تو — تاس بریز</div>' +
      '<div id="dice">تاس‌ها: —</div><div id="msg"></div><div id="offinfo"></div>' +
      '<button id="rollBtn">تاس بریز</button><button id="newBtn">بازی جدید</button></div>',
      scriptBackgammon());
  }
  if (GENRES_3D.includes(g)) {
    const html = gameShell(t, '<canvas id="game" width="400" height="360"></canvas>',
      `// 3D game (${g}) — Three.js scene\n` + script3D(g).replace('<script>', '').replace('</script>', ''));
    // The 3D script uses an ES module import; wrap it as a module script.
    return html.replace('<script>\n// 3D game', '<script type="module">\n// 3D game');
  }
  const gg = GENRES_2D.includes(g) ? g : 'runner';
  return gameShell(t, '<canvas id="game" width="400" height="360"></canvas>', script2D(gg));
}

function buildMultiFileGame(genre, title, dir) {
  const g0 = normalizeGenre(genre);
  const g = g0 === 'backgammon' ? 'backgammon' : (GENRES_2D.includes(g0) ? g0 : 'runner');
  const t = title || `بازی ${g}`;
  const outDir = dir || path.join(os.tmpdir(), `mini-hermes-game-${Date.now()}`);
  fs.mkdirSync(outDir, { recursive: true });
  const indexHtml = g === 'backgammon'
    ? `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(t)}</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<div id="hud">${escHtml(t)} — امتیاز: <span id="score">0</span></div>
<canvas id="game" width="640" height="480"></canvas>
<div id="bginfo"><div id="turn">نوبت تو — تاس بریز</div>
<div id="dice">تاس‌ها: —</div><div id="msg"></div><div id="offinfo"></div>
<button id="rollBtn">تاس بریز</button><button id="newBtn">بازی جدید</button></div>
<script src="game.js"></script>
</body>
</html>
`
    : `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(t)}</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<div id="hud">${escHtml(t)} — امتیاز: <span id="score">0</span></div>
<canvas id="game" width="400" height="360"></canvas>
<script src="game.js"></script>
</body>
</html>
`;
  const files = {
    'index.html': indexHtml,
    'style.css': `body { margin: 0; background: #111; color: #eee; font-family: sans-serif; text-align: center; }
canvas { background: #222; max-width: 100%; touch-action: none; }
#hud { padding: 8px; font-size: 18px; }
`,
    'game.js': script2D(g),
  };
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(outDir, name), content, 'utf8');
  }
  return { files: Object.keys(files), dir: outDir };
}

// --- Verification ----------------------------------------------------------

// Extract inline <script> bodies (non-module) from a single-file game
// and node --check each. Module scripts (Three.js) are skipped for
// the syntax check (they need an import map at runtime) and verified
// by the smoke test instead.
function extractScripts(html) {
  const out = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1] || '';
    if (/type\s*=\s*["']module["']/.test(attrs)) { out.push({ module: true, code: m[2] }); continue; }
    if (/src\s*=/.test(attrs)) continue;
    out.push({ module: false, code: m[2] });
  }
  return out;
}

function nodeCheck(code) {
  return new Promise((resolve) => {
    const tmp = path.join(__dirname, '.tmp-check-' + process.pid + '.js');
    fs.writeFileSync(tmp, code, 'utf8');
    execFile(process.execPath, ['--check', tmp], (err, stdout, stderr) => {
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      if (err) resolve({ ok: false, error: (stderr || err.message).trim().slice(0, 400) });
      else resolve({ ok: true });
    });
  });
}

async function verifyGame(filePath, opts = {}) {
  const receipt = createReceipt('verify-game');
  receipt.markTool('node-check');
  let html;
  try {
    html = fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    return { ok: false, error: `فایل بازی خوانده نشد: ${e.message}` };
  }
  const scripts = extractScripts(html);
  const results = [];
  for (const s of scripts) {
    if (s.module) { results.push({ module: true, skipped: 'module (smoke test covers it)' }); continue; }
    results.push(await nodeCheck(s.code));
  }
  const bad = results.find((r) => r.ok === false);
  if (bad) return { ok: false, error: `خطای سینتکس در بازی: ${bad.error}`, checks: results };
  // Headless smoke test (real browser if available, mocked in tests).
  receipt.markTool('browser-smoke');
  const browse = require('./browse');
  const smoke = await smokeTestPage(filePath, browse, opts);
  if (!smoke.ok) return { ok: false, error: `صفحه‌ی بازی بالا نیامد: ${smoke.error}`, checks: results, smoke };
  receipt.finish(filePath);
  return { ok: true, checks: results, smoke, receipt };
}

async function smokeTestPage(filePath, browse, opts = {}) {
  if (mocks.mockOn('GAME_SMOKE_MOCK') || opts.mock) {
    return { ok: true, mock: true, title: 'game', consoleErrors: [] };
  }
  const avail = browse.isBrowserAvailable();
  if (!avail.available) return { ok: false, error: avail.reason };
  const pw = browse.loadPlaywright();
  if (!pw || pw.mock) return { ok: false, error: 'مرورگر واقعی در دسترس نیست.' };
  let browser = null;
  try {
    browser = await pw.chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('file://' + path.resolve(filePath), { waitUntil: 'load', timeout: 15000 });
    await page.waitForTimeout(1500);
    const title = await page.title().catch(() => '');
    if (errors.length) return { ok: false, error: `خطاهای کنسول: ${errors.slice(0, 3).join(' | ')}`, consoleErrors: errors };
    return { ok: true, title, consoleErrors: [] };
  } catch (err) {
    return { ok: false, error: `smoke test نشد: ${err.message}` };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

module.exports = {
  GENRES_2D, GENRES_3D, normalizeGenre,
  buildGame, buildMultiFileGame, extractScripts, nodeCheck, verifyGame, smokeTestPage,
};
