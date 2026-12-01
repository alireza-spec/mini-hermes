// test/build-platforms.js — BUILD-PLATFORMS tests (offline).
// Run: node test/build-platforms.js  (exit 0 = all pass).
//
// Covers build.js end-to-end the way the bot calls it: scaffold ->
// check -> test -> verify on disk -> deliverable. No npm/pip installs
// in this suite (the registry is slow; live installs are verified by
// the smoke runs in the build report, not here). The one network call
// is analyzeWebApp against a LOCAL http server on 127.0.0.1.
// Bot smoke runs use a FAKE token and expect the auth failure — the
// bot must reach Telegram and fail, never exit 0 silently.
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const build = require('../build');
const skillsMod = require('../skills');

fs.mkdirSync(path.join(os.homedir(), '.cache'), { recursive: true });
const OUT = fs.mkdtempSync(path.join(os.homedir(), '.cache', 'mini-hermes-build-test-'));
// NOTE: the temp dir is under $HOME (not os.tmpdir()) on purpose:
// diskGuard measures the filesystem the build writes to, and this
// VM's /tmp is a 512 MB tmpfs — below the 8 GB guard floor.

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

function ctx() {
  return { userId: 1, chatId: 1, outDir: path.join(OUT, 'skills') };
}

// Local web app: one HTML page + one JS bundle that calls APIs.
function startFakeWebApp() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      if (req.url === '/app.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end(`fetch('/api/notes').then(r => r.json());\nfetch('https://api.example.com/v1/items').then(r => r.json());\n`);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<!DOCTYPE html><html><head><title>Fake App</title></head><body><script src="/app.js"></script><img src="/logo.png"></body></html>');
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}

async function main() {
  console.log('build-platforms tests (out: ' + OUT + ')');

  await check('build.js exports all builders', async () => {
    for (const fn of ['build', 'buildBot', 'buildSite', 'buildApp', 'buildDb', 'patchFile', 'deployGit', 'deployPages', 'analyzeWebApp', 'analyzeApk', 'extractFromApp', 'buildPlatformsStatus', 'diskGuard']) {
      assert.strictEqual(typeof build[fn], 'function', fn);
    }
    assert.deepStrictEqual(Object.keys(build.BOT_PLATFORMS).sort(), ['node-telegram-bot-api', 'python-telegram-bot', 'telegraf', 'zerodep']);
    assert.strictEqual(build.DISK_GUARD_FREE_GB, 8);
  });

  await check('diskGuard refuses an impossible install, accepts a small one', async () => {
    const no = build.diskGuard(1024 * 1024, 'impossible test install', OUT);
    assert.strictEqual(no.ok, false);
    assert.match(no.error, /دیسک کافی نیست/);
    const yes = build.diskGuard(1, 'tiny test', OUT);
    assert.strictEqual(yes.ok, true);
    assert.ok(yes.freeGB > 0);
  });

  await check('buildBot zerodep: scaffold + check + fake-token smoke + verified tar.gz', async () => {
    const r = await build.buildBot({ platform: 'zerodep', name: 'test-zero-bot', outDir: path.join(OUT, 'bots') });
    assert.strictEqual(r.ok, true, r.error || JSON.stringify(r.steps));
    assert.ok(r.out && fs.existsSync(r.out), 'deliverable missing on disk');
    assert.ok(fs.statSync(r.out).size > 0);
    assert.ok(r.files.some((f) => f.path === 'bot.js'));
    assert.ok(r.steps.some((s) => s.name === 'smoke-run' && s.ok), 'smoke-run step missing');
    assert.strictEqual(r.receipt.ran, true);
    assert.ok(fs.existsSync(path.join(r.dir, 'bot.js')));
    assert.ok(fs.existsSync(path.join(r.dir, '.env.example')));
  });

  await check('buildBot unknown platform fails with NO deliverable', async () => {
    const r = await build.buildBot({ platform: 'no-such-lib', name: 'x', outDir: path.join(OUT, 'bots') });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.out, null);
  });

  await check('buildBot telegraf template passes node --check without install', async () => {
    const r = await build.buildBot({ platform: 'telegraf', name: 'test-telegraf', outDir: path.join(OUT, 'bots'), installDeps: false, smoke: false });
    assert.strictEqual(r.ok, true, r.error || '');
    assert.ok(fs.existsSync(r.out));
    // Honesty rule: the skipped smoke run must be IN the result —
    // the success message must not claim the bot was executed.
    assert.ok(r.verification.skipped.some((s) => s.startsWith('smoke-run')), 'verification.skipped must name the skipped smoke run');
    assert.ok(r.output.includes('انجام نشد'), 'output must name what did not run');
  });

  await check('buildBot python-telegram-bot template passes py_compile without install', async () => {
    const r = await build.buildBot({ platform: 'python-telegram-bot', name: 'test-ptb', outDir: path.join(OUT, 'bots'), installDeps: false, smoke: false });
    assert.strictEqual(r.ok, true, r.error || '');
    assert.ok(fs.existsSync(r.out));
  });

  await check('buildSite single: page served with HTTP 200 + verified file', async () => {
    const r = await build.buildSite({ kind: 'single', title: 'Test Site', outDir: path.join(OUT, 'sites') });
    assert.strictEqual(r.ok, true, r.error || '');
    assert.ok(r.out && fs.existsSync(r.out));
    assert.ok(fs.readFileSync(r.out, 'utf8').includes('Test Site'));
    assert.ok(r.steps.some((s) => s.name === 'serve-check' && s.ok));
  });

  await check('buildSite unknown kind fails with NO deliverable', async () => {
    const r = await build.buildSite({ kind: 'no-such-kind', title: 'x', outDir: path.join(OUT, 'sites') });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.out, null);
  });

  await check('buildApp python: real smoke test (server up, note created + listed)', async () => {
    const r = await build.buildApp({ stack: 'python', name: 'test-py-app', outDir: path.join(OUT, 'apps') });
    assert.strictEqual(r.ok, true, r.error || JSON.stringify(r.steps));
    assert.ok(r.out && fs.existsSync(r.out));
    assert.ok(r.steps.some((s) => s.name === 'smoke-test' && s.ok));
    assert.ok(fs.existsSync(path.join(r.dir, 'app.py')));
    assert.ok(fs.existsSync(path.join(r.dir, 'schema.sql')));
  });

  await check('buildApp unknown stack fails with NO deliverable', async () => {
    const r = await build.buildApp({ stack: 'ruby', name: 'x', outDir: path.join(OUT, 'apps') });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.out, null);
  });

  await check('buildDb python: schema really runs in SQLite, probe db removed', async () => {
    const r = await build.buildDb({ stack: 'python', name: 'test-db', outDir: path.join(OUT, 'db') });
    assert.strictEqual(r.ok, true, r.error || '');
    assert.ok(r.out && fs.existsSync(r.out));
    assert.ok(!fs.existsSync(path.join(r.dir, 'app.db')), 'probe app.db must be removed, not shipped');
    assert.ok(fs.existsSync(path.join(r.dir, 'schema.sql')));
    assert.ok(fs.existsSync(path.join(r.dir, 'db.py')));
  });

  await check('patchFile: replaces once, syntax-checks, refuses a missing find, restores on breakage', async () => {
    const dir = path.join(OUT, 'patch');
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'sample.js');
    fs.writeFileSync(f, 'const x = 1;\nconsole.log(x);\n', 'utf8');
    const r = await build.patchFile({ file: f, find: 'const x = 1;', replace: 'const x = 2;' });
    assert.strictEqual(r.ok, true, r.error || '');
    assert.strictEqual(r.changedBlocks, 1);
    assert.ok(fs.readFileSync(f, 'utf8').includes('const x = 2;'));
    const miss = await build.patchFile({ file: f, find: 'no such text here', replace: 'y' });
    assert.strictEqual(miss.ok, false);
    assert.ok(fs.readFileSync(f, 'utf8').includes('const x = 2;'), 'file must be unchanged after a refused patch');
    const broken = await build.patchFile({ file: f, find: 'const x = 2;', replace: 'const x = ;' });
    assert.strictEqual(broken.ok, false);
    assert.ok(fs.readFileSync(f, 'utf8').includes('const x = 2;'), 'file must be restored after a breaking patch');
  });

  await check('deployGit/deployPages refuse without confirm (nothing runs)', async () => {
    const g = await build.deployGit({ dir: OUT, confirm: false });
    assert.strictEqual(g.ok, false);
    assert.strictEqual(g.needsConfirm, true);
    const p = await build.deployPages({ dir: OUT, confirm: false });
    assert.strictEqual(p.ok, false);
    assert.strictEqual(p.needsConfirm, true);
  });

  await check('deployPages with confirm but no token refuses plainly', async () => {
    const savedToken = process.env.CLOUDFLARE_API_TOKEN;
    const savedAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    try {
      const p = await build.deployPages({ dir: OUT, project: 'test-proj', confirm: true });
      assert.strictEqual(p.ok, false);
      assert.match(p.error, /توکن Cloudflare نیست/);
    } finally {
      if (savedToken !== undefined) process.env.CLOUDFLARE_API_TOKEN = savedToken;
      if (savedAccount !== undefined) process.env.CLOUDFLARE_ACCOUNT_ID = savedAccount;
    }
  });

  await check('analyzeWebApp extracts endpoints from a local web app', async () => {
    const { srv, port } = await startFakeWebApp();
    try {
      const r = await build.analyzeWebApp({ url: `http://127.0.0.1:${port}/`, outDir: path.join(OUT, 'analysis') });
      assert.strictEqual(r.ok, true, r.error || '');
      assert.ok(r.out && fs.existsSync(r.out));
      const endpoints = JSON.parse(fs.readFileSync(path.join(r.dir, 'endpoints.json'), 'utf8'));
      assert.ok(endpoints.endpoints.includes('/api/notes'), 'missing /api/notes: ' + JSON.stringify(endpoints.endpoints));
      assert.ok(endpoints.endpoints.includes('https://api.example.com/v1/items'), 'missing absolute API URL');
      assert.ok(fs.existsSync(path.join(r.dir, 'report.md')));
      assert.ok(fs.existsSync(path.join(r.dir, 'bundles', 'bundle-0.js')));
      // Honesty rule: the verification evidence travels with the
      // reply — tools that ran, files verified, nothing skipped here.
      assert.ok(r.verification.tools.includes('fetch'), 'verification.tools must list fetch');
      assert.ok(r.verification.tools.includes('fetch-bundles'), 'verification.tools must list fetch-bundles');
      assert.ok(r.verification.files.some((f) => f.path === 'endpoints.json' && f.bytes > 0));
      assert.deepStrictEqual(r.verification.skipped, []);
      assert.ok(r.output.includes('1/1 باندل'), 'output must state the bundle evidence');
    } finally { srv.close(); }
  });

  await check('analyzeApk refuses a missing file and a non-APK file', async () => {
    const miss = await build.analyzeApk({ file: path.join(OUT, 'nope.apk'), outDir: path.join(OUT, 'analysis') });
    assert.strictEqual(miss.ok, false);
    const notApk = path.join(OUT, 'note.txt');
    fs.writeFileSync(notApk, 'hello', 'utf8');
    const bad = await build.analyzeApk({ file: notApk, outDir: path.join(OUT, 'analysis') });
    assert.strictEqual(bad.ok, false);
  });

  await check('analyzeApk with no working extractor fails, never reports done', async () => {
    // A fake .apk (not a real APK): whatever extractor exists must
    // fail or be missing — either way nothing is extracted, so the
    // result must be a failure with NO deliverable, and the failure
    // report path is returned for debugging (not as `out`).
    const fake = path.join(OUT, 'fake.apk');
    fs.writeFileSync(fake, 'this is not a real apk', 'utf8');
    const r = await build.analyzeApk({ file: fake, outDir: path.join(OUT, 'analysis') });
    assert.strictEqual(r.ok, false, 'an unextractable APK must not report success');
    assert.strictEqual(r.out, null, 'no deliverable when nothing was extracted');
    assert.match(r.error, /هیچ استخرای/);
    assert.ok(r.verification.skipped.length > 0, 'verification.skipped must name the tools that did not run');
    assert.ok(r.report && fs.existsSync(r.report), 'the failure report must exist on disk');
  });

  await check('live progress: buildBot emits phases through onProgress (no UI of its own)', async () => {
    const events = [];
    const r = await build.buildBot({ platform: 'zerodep', name: 'progress-bot', outDir: path.join(OUT, 'progress'), onProgress: (e) => events.push(e) });
    assert.strictEqual(r.ok, true, r.error || '');
    assert.ok(events.length >= 2, `expected >=2 progress events, got ${events.length}`);
    assert.ok(events.every((e) => typeof e.phase === 'string' && e.phase && typeof e.step === 'string' && e.step), 'each event needs phase + step');
    assert.strictEqual(events[0].step, 'start');
    assert.ok(events.some((e) => e.step === 'smoke-run'), 'smoke-run phase must be reported');
  });

  await check('contextual actions: build results carry only real follow-ups (skill + args)', async () => {
    const names = new Set(skillsMod.listSkills().skills.map((s) => s.name));
    const bot = await build.buildBot({ platform: 'zerodep', name: 'actions-bot', outDir: path.join(OUT, 'actions') });
    assert.strictEqual(bot.ok, true, bot.error || '');
    assert.ok(Array.isArray(bot.actions) && bot.actions.length > 0, 'bot result must carry actions');
    for (const a of bot.actions) {
      assert.ok(typeof a.label === 'string' && a.label, 'action needs a label');
      assert.ok(names.has(a.skill), `action skill ${a.skill} must be a wired skill`);
      assert.ok(a.args && typeof a.args === 'object', 'action needs args');
    }
    const site = await build.buildSite({ kind: 'single', title: 'Actions Site', outDir: path.join(OUT, 'actions-site') });
    assert.strictEqual(site.ok, true, site.error || '');
    assert.ok(Array.isArray(site.actions) && site.actions.some((a) => a.skill === 'website-launch-hosting'), 'site must offer the real Pages deploy action');
    const apk = await build.analyzeApk({ file: path.join(OUT, 'fake.apk'), outDir: path.join(OUT, 'actions-apk') });
    assert.strictEqual(apk.ok, false);
    assert.ok(!apk.actions, 'a failed analysis must NOT offer follow-up buttons');
  });

  await check('approval gate: installs propose first (تایید/لغو) and install NOTHING before تایید', async () => {
    const bot = await build.buildBot({ platform: 'telegraf', name: 'gate-bot', outDir: path.join(OUT, 'gate-bots'), installDeps: true });
    assert.strictEqual(bot.ok, false);
    assert.strictEqual(bot.needsConfirm, true, 'telegraf install must need confirmation');
    assert.match(bot.confirmDetail || '', /telegraf/);
    assert.strictEqual(bot.install.dep, 'telegraf');
    assert.strictEqual(bot.install.sizeMB, 10);
    assert.strictEqual(typeof bot.install.freeGB, 'number');
    assert.ok(!fs.existsSync(path.join(OUT, 'gate-bots', 'gate-bot')), 'gate must create NOTHING before approval');
    const site = await build.buildSite({ kind: 'vite', title: 'Gate Site', outDir: path.join(OUT, 'gate-sites') });
    assert.strictEqual(site.needsConfirm, true, 'vite build must need confirmation');
    assert.match(site.confirmDetail || '', /Vite/);
    assert.ok(!fs.existsSync(path.join(OUT, 'gate-sites', 'gate-site')), 'vite gate must create NOTHING before approval');
    const app = await build.buildApp({ stack: 'node', name: 'gate-app', outDir: path.join(OUT, 'gate-apps') });
    assert.strictEqual(app.needsConfirm, true, 'node app must need confirmation');
    assert.match(app.confirmDetail || '', /better-sqlite3/);
    assert.ok(!fs.existsSync(path.join(OUT, 'gate-apps', 'gate-app')), 'node-app gate must create NOTHING before approval');
    // No-install builds need NO approval: zerodep bot, single site, python app.
    const zero = await build.buildBot({ platform: 'zerodep', name: 'gate-zero', outDir: path.join(OUT, 'gate-bots') });
    assert.strictEqual(zero.ok, true, zero.error || '');
    assert.strictEqual(zero.needsConfirm, false);
    const single = await build.buildSite({ kind: 'single', title: 'Gate Single', outDir: path.join(OUT, 'gate-sites') });
    assert.strictEqual(single.ok, true, single.error || '');
    assert.strictEqual(single.needsConfirm, false);
    const py = await build.buildApp({ stack: 'python', name: 'gate-py', outDir: path.join(OUT, 'gate-apps') });
    assert.strictEqual(py.ok, true, py.error || '');
    assert.strictEqual(py.needsConfirm, false);
  });

  await check('approval gate: confirm replay reproduces the approved build from text alone', async () => {
    // The server's skill-confirm executor re-runs with only
    // {query, text, confirmed:true} — the skill must recover the
    // same build from the text, or تایید would run a different build.
    const c = ctx();
    const vite = await skillsMod.runSkill('website-building', { query: 'سایت vite من' }, c);
    assert.strictEqual(vite.needsConfirm, true, 'vite must be parsed out of the free text');
    assert.match(vite.confirmDetail || '', /Vite/);
    const bot = await skillsMod.runSkill('build-apps-bots-scripts', { query: 'ربات telegraf با نصب وابستگی' }, c);
    assert.strictEqual(bot.needsConfirm, true, 'telegraf + installDeps must be parsed out of the free text');
    assert.match(bot.confirmDetail || '', /telegraf/);
    const plain = await skillsMod.runSkill('website-building', { query: 'سایت من' }, c);
    assert.strictEqual(plain.ok, true, plain.error || '');
    assert.strictEqual(plain.needsConfirm, false);
  });

  await check('skills.js wiring: build skills run through build.js', async () => {
    const c = ctx();
    const bot = await skillsMod.runSkill('build-apps-bots-scripts', { name: 'skill-bot' }, c);
    assert.strictEqual(bot.ok, true, bot.error || '');
    assert.ok(bot.out && fs.existsSync(bot.out), 'skill deliverable missing on disk');
    const site = await skillsMod.runSkill('website-building', { title: 'Skill Site' }, c);
    assert.strictEqual(site.ok, true, site.error || '');
    assert.ok(site.out && fs.existsSync(site.out));
    const gh = await skillsMod.runSkill('github', { action: 'push' }, c);
    assert.strictEqual(gh.ok, false);
    assert.strictEqual(gh.needsConfirm, true);
    const status = await build.buildPlatformsStatus();
    assert.strictEqual(status.ok, true);
    assert.strictEqual(typeof status.platforms.disk.freeGB, 'number');
  });

  console.log(`\nbuild-platforms: ${pass} passed, ${fail} failed`);
  try { fs.rmSync(OUT, { recursive: true, force: true }); } catch { /* keep for debugging */ }
  process.exit(fail ? 1 : 0);
}

main().catch((err) => {
  console.error('test crashed:', err);
  process.exit(1);
});
