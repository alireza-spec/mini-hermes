// games.js — Mini-Hermes v3 game building.
// Real templates the bot can generate AND verify: single-file HTML5
// games (Canvas 2D and Three.js/WebGL 3D) and multi-file web game
// projects. Genre starters: platformer, racer, puzzle, shooter,
// runner, simulation — each with a real game loop, input handling,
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

const GENRES_2D = ['platformer', 'racer', 'puzzle', 'shooter', 'runner', 'simulation'];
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

function script2D(genre) {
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
  const g = String(genre || 'runner').toLowerCase();
  const t = title || `بازی ${g}`;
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
  const g = GENRES_2D.includes(genre) ? genre : 'runner';
  const t = title || `بازی ${g}`;
  const outDir = dir || path.join(os.tmpdir(), `mini-hermes-game-${Date.now()}`);
  fs.mkdirSync(outDir, { recursive: true });
  const files = {
    'index.html': `<!DOCTYPE html>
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
`,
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
  if (process.env.GAME_SMOKE_MOCK === '1' || opts.mock) {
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
  GENRES_2D, GENRES_3D,
  buildGame, buildMultiFileGame, extractScripts, nodeCheck, verifyGame, smokeTestPage,
};
