// v4.1 games tests — standalone, offline. Run: node test/v4.1-games.js
// (exit 0 = all pass). Covers: buildGame('backgammon') returns a
// complete single-file HTML5 game (canvas + script, Persian UI, dice and
// bear-off logic), the extracted script passes node --check, verifyGame
// passes with the mock smoke test, the 'takhte' / 'تخته‌نرد' aliases
// resolve to backgammon, existing genres still build, and the game
// rules themselves (via a vm harness with stubbed DOM/canvas): initial
// setup, hitting a blot, entering from the bar, bearing off (exact die,
// higher die, and the higher-point block), win detection, and the
// computer AI (picks a legal move, prefers hitting a blot).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const games = require('../games');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}

async function main() {
  process.env.MINI_HERMES_TEST_MOCKS = '1'; // v5: mock gate flag
  process.env.GAME_SMOKE_MOCK = '1';

  // --- 1. buildGame('backgammon') output ----------------------------------
  const html = games.buildGame('backgammon', 'تخته‌نرد');
  check('backgammon: returns HTML with a canvas', html.includes('<canvas'));
  check('backgammon: board canvas is 640x480', html.includes('width="640"') && html.includes('height="480"'));
  check('backgammon: has an inline script', html.includes('<script>'));
  check('backgammon: has a roll button', html.includes('id="rollBtn"'));
  check('backgammon: Persian label نوبت تو', html.includes('نوبت تو'));
  check('backgammon: Persian label نوبت کامپیوتر', html.includes('نوبت کامپیوتر'));
  check('backgammon: Persian label تاس بریز', html.includes('تاس بریز'));
  check('backgammon: dice logic marker rollDice', html.includes('rollDice'));
  check('backgammon: bear-off logic marker isBearOffMove', html.includes('isBearOffMove'));
  check('backgammon: bear-off logic marker homeAll', html.includes('homeAll'));
  check('backgammon: bar/hit logic markers', html.includes('bar') && html.includes('hit'));
  check('backgammon: win message marker', html.includes('تو بردی'));
  check('backgammon: listed in GENRES_2D', games.GENRES_2D.includes('backgammon'));

  // --- 2. Aliases resolve to backgammon ------------------------------------
  for (const a of ['takhte', 'takhtehnard', 'تخته‌نرد']) {
    const h = games.buildGame(a, 'x');
    check(`alias '${a}' resolves to backgammon`,
      h.includes('rollDice') && h.includes('isBearOffMove') && h.includes('width="640"'));
  }
  check("normalizeGenre('takhte') === 'backgammon'", games.normalizeGenre('takhte') === 'backgammon');
  check("normalizeGenre('runner') stays 'runner'", games.normalizeGenre('runner') === 'runner');

  // --- 3. node --check on the extracted inline script ----------------------
  const scripts = games.extractScripts(html);
  check('backgammon: exactly one non-module inline script',
    scripts.length === 1 && scripts[0].module === false);
  for (const s of scripts) {
    if (s.module) continue;
    const r = await games.nodeCheck(s.code);
    check('backgammon: node --check passes on extracted script', r.ok, r.error);
  }

  // --- 4. verifyGame with the mock smoke test ------------------------------
  const tmp = path.join(os.tmpdir(), 'v41-backgammon-' + process.pid + '.html');
  fs.writeFileSync(tmp, html, 'utf8');
  try {
    const v = await games.verifyGame(tmp, { mock: true });
    check('backgammon: verifyGame (mock smoke) passes', v.ok === true, v.error);
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }

  // --- 5. Existing genres still build + pass node --check -------------------
  for (const g of ['runner', 'puzzle']) {
    const h = games.buildGame(g, 'test ' + g);
    check(`genre ${g}: still builds`, h.includes('<canvas') && h.includes('<script>'));
    const sc = games.extractScripts(h);
    let allOk = sc.length > 0;
    for (const s of sc) {
      if (s.module) continue;
      const r = await games.nodeCheck(s.code);
      if (!r.ok) { allOk = false; console.log(`  nodeCheck error (${g}): ${r.error}`); }
    }
    check(`genre ${g}: node --check passes`, allOk);
  }
  check('unknown genre still falls back to runner',
    games.buildGame('nope', 'x').includes('jump()'));

  // --- 6. Game rules in a vm harness (stubbed DOM/canvas) ------------------
  const code = scripts[0].code;
  const ctxStub = new Proxy({}, {
    get: () => function () {},
    set: () => true,
  });
  const canvasStub = {
    width: 640, height: 480,
    getContext: () => ctxStub,
    addEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 480 }),
  };
  const els = {};
  const elemStub = () => ({ textContent: '', disabled: false, addEventListener: () => {} });
  const sandbox = {
    console, Math, JSON,
    document: { getElementById: (id) => (id === 'game' ? canvasStub : (els[id] || (els[id] = elemStub()))) },
    setTimeout: () => 0,
    requestAnimationFrame: () => 0,
    addEventListener: () => {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const bg = sandbox.__backgammon;
  check('vm harness: game exposes __backgammon hook', !!bg);
  if (!bg) { finish(); return; }

  const count = (st, p) => st.points.reduce((a, pt) => a + (pt.p === p ? pt.n : 0), 0);

  // Initial setup: 15 checkers per side, standard layout.
  bg.setup();
  let st = bg.state();
  check('rules: initial setup has 15 checkers per side', count(st, 0) === 15 && count(st, 1) === 15,
    `you=${count(st, 0)} cpu=${count(st, 1)}`);
  check('rules: initial setup has nobody on the bar or off',
    st.bar[0] === 0 && st.bar[1] === 0 && st.off[0] === 0 && st.off[1] === 0);

  // Hitting a blot: your checker at 11, black blot at 10, die 1.
  bg.setup();
  st = bg.state();
  st.points[10] = { n: 1, p: 1 };
  st.points[11] = { n: 1, p: 0 };
  bg.setDice([1]);
  const moves = bg.legalMoves(0);
  const hitMove = moves.find((m) => m.from === 11 && m.to === 10);
  check('rules: hitting move is generated (11 -> 10, die 1)', !!hitMove && hitMove.hit === true);
  bg.applyMove(hitMove, 0);
  st = bg.state();
  check('rules: hit sends the opponent checker to the bar', st.bar[1] === 1, `bar[1]=${st.bar[1]}`);
  check('rules: destination holds your checker after the hit',
    st.points[10].n === 1 && st.points[10].p === 0);

  // Blocked point: a 2-checker point cannot be landed on.
  bg.setup();
  st = bg.state();
  st.points[10] = { n: 2, p: 1 };
  st.points[11] = { n: 1, p: 0 };
  bg.setDice([1]);
  check('rules: a 2-checker point is blocked (no 11 -> 10 move)',
    !bg.legalMoves(0).some((m) => m.from === 11 && m.to === 10));

  // Entering from the bar: only entry moves, die 3 enters at point 22 (idx 21).
  bg.setup();
  st = bg.state();
  st.bar[0] = 1;
  bg.setDice([3]);
  const barMoves = bg.legalMoves(0);
  check('rules: on the bar only entry moves are legal',
    barMoves.length > 0 && barMoves.every((m) => m.from === -1));
  check('rules: bar entry with die 3 lands on idx 21',
    barMoves.some((m) => m.to === 21 && m.die === 3));

  // Bar entry blocked: entry point held by 2 opposing checkers.
  bg.setup();
  st = bg.state();
  st.bar[0] = 1;
  st.points[23] = { n: 2, p: 1 };
  bg.setDice([1]);
  check('rules: blocked bar entry means no move at all', bg.legalMoves(0).length === 0);

  // Bearing off with the exact die.
  bg.setup();
  st = bg.state();
  for (let i = 0; i < 24; i++) st.points[i] = { n: 0, p: null };
  st.points[0] = { n: 15, p: 0 };
  bg.setDice([1]);
  check('rules: bear off with the exact die (idx 0, die 1)',
    bg.legalMoves(0).some((m) => m.from === 0 && m.to === -2 && m.die === 1));

  // Bearing off with a higher die when no checker is on a higher point.
  bg.setDice([6]);
  check('rules: bear off with a higher die when no higher checkers',
    bg.legalMoves(0).some((m) => m.from === 0 && m.to === -2));

  // Higher die is blocked when a checker sits on a higher point.
  bg.setup();
  st = bg.state();
  for (let i = 0; i < 24; i++) st.points[i] = { n: 0, p: null };
  st.points[0] = { n: 1, p: 0 };
  st.points[5] = { n: 1, p: 0 };
  bg.setDice([6]);
  const offMoves = bg.legalMoves(0);
  check('rules: higher-die bear-off blocked by a checker on a higher point',
    !offMoves.some((m) => m.from === 0 && m.to === -2));
  check('rules: the higher checker itself can bear off',
    offMoves.some((m) => m.from === 5 && m.to === -2));

  // No bear-off while checkers are still outside the home board.
  bg.setup();
  st = bg.state();
  for (let i = 0; i < 24; i++) st.points[i] = { n: 0, p: null };
  st.points[0] = { n: 14, p: 0 };
  st.points[10] = { n: 1, p: 0 };
  bg.setDice([1]);
  check('rules: no bear-off while a checker is outside the home board',
    !bg.legalMoves(0).some((m) => m.to === -2));

  // Win detection: bearing off the last checker ends the game.
  bg.setup();
  st = bg.state();
  for (let i = 0; i < 24; i++) st.points[i] = { n: 0, p: null };
  st.points[0] = { n: 1, p: 0 };
  st.off[0] = 14;
  bg.setDice([1]);
  const winMove = bg.legalMoves(0).find((m) => m.to === -2);
  check('rules: last checker has a bear-off move', !!winMove);
  bg.applyMove(winMove, 0);
  st = bg.state();
  check('rules: bearing off the 15th checker wins the game',
    st.off[0] === 15 && st.over === true, `off=${st.off[0]} over=${st.over}`);

  // Computer AI: picks a legal move from the opening position.
  bg.setup();
  bg.setDice([3, 4]);
  const ai = bg.aiChoose();
  const aiLegal = ai && bg.legalMoves(1).some((m) => m.from === ai.from && m.to === ai.to && m.die === ai.die);
  check('AI: chooses a legal move from the opening position', aiLegal === true);

  // Computer AI: prefers hitting a blot over a quiet move.
  bg.setup();
  st = bg.state();
  for (let i = 0; i < 24; i++) st.points[i] = { n: 0, p: null };
  st.points[10] = { n: 1, p: 0 }; // your blot
  st.points[7] = { n: 1, p: 1 }; // cpu checker, die 3 -> 10 hits it
  st.points[20] = { n: 1, p: 1 }; // cpu checker, die 3 -> 23 is quiet
  bg.setDice([3]);
  const aiHit = bg.aiChoose();
  check('AI: prefers hitting a blot', !!aiHit && aiHit.hit === true && aiHit.to === 10,
    aiHit ? `chose from=${aiHit.from} to=${aiHit.to} hit=${aiHit.hit}` : 'no move');

  finish();
}

function finish() {
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length) {
    console.log('Failed:');
    for (const f of failed) console.log('  - ' + f.name);
  }
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error('test crashed:', err);
  process.exit(1);
});
