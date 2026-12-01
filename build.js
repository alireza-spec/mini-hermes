// build.js — Mini-Hermes BUILD-PLATFORMS (v6.3).
//
// What this is: the bot stops ANNOUNCING builds and starts EXECUTING
// them. One pipeline for every build platform (Telegram bots, static
// sites, Node/Python apps, SQLite stores, deploy routes, app analysis):
//
//   scaffold (real files written) -> check (node --check / py_compile /
//   vite build / npm test, all run for real) -> verify (every output
//   file exists on disk, non-empty, via work.verifyFile) -> deliver
//   (one real file: the project tar.gz, or the single file itself).
//
// EXECUTION-FIRST (user order 2026-12-01 23:52): a build that claims
// success without a verified file on disk is a FAILURE. Every step
// records what actually ran (command + exit code + real output); the
// result carries a receipt (work.js createReceipt) and the step list.
// On ANY failed step the result is { ok: false, step, error } with NO
// deliverable — never a description of what "would be" built.
//
// HONESTY RULE, EXTENDED (user order 2026-12-01 00:08 — "الکی چیزی
// نگن که کاری انجام داده درحالی که انجام نداده یا ثابت نکرده"):
// the same rule covers app-analysis. Every "done" claim needs a real
// execution AND a verification (file on disk, tool output, live
// check) BEFORE it is said. The success message comes only after the
// verification step, and the verification evidence (what ran, what
// was checked, what did NOT run and why) travels in the reply as
// `verification: { tools, files, skipped }`. An extraction that was
// never run or never verified is never reported as done — when no
// extraction tool ran at all (analyzeApk), the result is a failure
// with out=null, however complete the failure report on disk is.
//
// DISK GUARD (user order 2026-12-01 23:52, Altare lesson: the box
// died at 100% disk, 51/40 GiB): before every install or heavy step,
// diskGuard() checks free space and REFUSES when the codespace would
// drop below 8 GB free on its 32 GB disk. Measured sizes (this VM,
// 2026-12-01, npm registry reachable but SLOW — telegraf alone took
// ~2 min; allow 10 min per npm install):
//   telegraf 4.16.3            ~1.5 MB node_modules (17 pkgs)
//   node-telegram-bot-api 2.5  ~6 MB
//   better-sqlite3 13.2.0      ~5 MB (native prebuild)
//   vite 8.4.0                 ~45 MB (rollup + esbuild)
//   wrangler 4.170.0           ~230 MB (largest single dep)
//   python-telegram-bot 22.5   ~15 MB incl. httpx deps
//   androguard (pip)           ~50 MB incl. deps
//   apktool jar                ~20 MB (+ JRE headless ~200 MB)
//   jadx                       ~45 MB (+ the same JRE)
//   Total prepared installs: ~600 MB worst case — base 3.4 GB +
//   extra-tools ~1.3-3.2 GB + this ~0.6 GB stays far under the
//   guard (32 - 8 = 24 GB usable; projected free ~24 GB).
//   See scripts/install-build-tools.sh for the same table.
//
// NO keys or tokens anywhere here. Deploy functions check for the
// user's token at RUN time (transient-secrets flow) and refuse
// plainly when it is absent. The bot never stores a deploy token.
//
// Templates live in build-templates/ (plain files, {{NAME}}/{{TITLE}}
// placeholders). dev.js keeps the zero-dependency scaffold + site
// builders; this module is the framework path (Telegraf, Vite, ...).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { execFile, spawn } = require('node:child_process');
const dev = require('./dev');
const { nodeCheck, extractScripts } = require('./games');
const { createReceipt, verifyFile, countChangedBlocks } = require('./work');

const TEMPLATES_DIR = path.join(__dirname, 'build-templates');
const TOOLS_DIR = path.join(os.homedir(), '.mini-hermes-tools');
const BUILD_ROOT_DEFAULT = path.join(os.tmpdir(), 'mini-hermes-builds');
// Hard floor from the user order: never let the codespace drop
// below this much free disk (32 GB disk, ~8 GB must stay free).
const DISK_GUARD_FREE_GB = 8;

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function slug(name) {
  return String(name || 'app').trim().toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'app';
}

function titleOf(name) {
  return String(name || 'برنامه‌ی من').trim();
}

// Run a command with NO shell (argv array only). Returns
// { code, stdout, stderr }. Timeout kills the child; a timeout is
// a failure, never a silent pass.
function run(cmd, args, opts = {}) {
  const timeoutMs = opts.timeoutMs || 120000;
  return new Promise((resolve) => {
    execFile(cmd, args, {
      cwd: opts.cwd || undefined,
      env: opts.env || process.env,
      timeout: timeoutMs,
      maxBuffer: 16 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      if (err && err.killed) {
        resolve({ code: -1, stdout: String(stdout || ''), stderr: `timeout after ${timeoutMs}ms`, timedOut: true });
        return;
      }
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
      });
    });
  });
}

function diskFreeGB() {
  try {
    const s = fs.statfsSync('/');
    return (s.bsize * s.bfree) / 1073741824;
  } catch {
    return null;
  }
}

// The disk guard. requiredMB is the size of what the next step will
// write; fsPath is the filesystem it will write to (default '/').
// Refuses when free space AFTER the step would drop below
// DISK_GUARD_FREE_GB. Returns { ok, freeGB, freeAfterGB } or
// { ok: false, error } — callers MUST check ok before installing.
function diskGuard(requiredMB, label, fsPath) {
  let free = null;
  // The target dir may not exist yet — measure the nearest existing
  // parent (same filesystem).
  let p = fsPath || '/';
  for (let i = 0; i < 8; i++) {
    try {
      const s = fs.statfsSync(p);
      free = (s.bsize * s.bfree) / 1073741824;
      break;
    } catch {
      const parent = path.dirname(p);
      if (parent === p) break;
      p = parent;
    }
  }
  if (free === null) {
    return { ok: false, error: 'حافظه‌ی آزاد دیسک خوانده نشد؛ برای امنیت نصب متوقف شد.' };
  }
  const after = free - (Number(requiredMB) || 0) / 1024;
  if (after < DISK_GUARD_FREE_GB) {
    return {
      ok: false, freeGB: +free.toFixed(2),
      error: `دیسک کافی نیست: الان ${free.toFixed(1)} GB آزاد است و «${label || 'نصب'}» حدود ${requiredMB} MB می‌خواهد؛ بعد از آن کمتر از ${DISK_GUARD_FREE_GB} GB آزاد می‌ماند. نصب متوقف شد تا دیسک پر نشود.`,
    };
  }
  return { ok: true, freeGB: +free.toFixed(2), freeAfterGB: +after.toFixed(2) };
}

// Is a command on PATH (or in the tools dir)? Fixed strings only,
// no shell interpolation.
async function commandExists(name) {
  const r = await run('sh', ['-c', `command -v ${name}`], { timeoutMs: 10000 });
  if (r.code === 0 && r.stdout.trim()) return true;
  try {
    if (fs.existsSync(path.join(TOOLS_DIR, 'bin', name))) return true;
  } catch { /* ignore */ }
  return false;
}

function commandPath(name) {
  const p = path.join(TOOLS_DIR, 'bin', name);
  try { if (fs.existsSync(p)) return p; } catch { /* ignore */ }
  return name;
}

function copyTemplate(srcDir, destDir, vars) {
  fs.mkdirSync(destDir, { recursive: true });
  const walk = (src, dest) => {
    for (const e of fs.readdirSync(src, { withFileTypes: true })) {
      const s = path.join(src, e.name);
      const d = path.join(dest, e.name);
      if (e.isDirectory()) { fs.mkdirSync(d, { recursive: true }); walk(s, d); continue; }
      let content = fs.readFileSync(s, 'utf8');
      for (const [k, v] of Object.entries(vars || {})) {
        content = content.split(`{{${k}}}`).join(v);
      }
      fs.writeFileSync(d, content, 'utf8');
    }
  };
  walk(srcDir, destDir);
}

function listFilesRecursive(dir, base) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (['node_modules', '.venv', '.git', 'dist', 'data', '.smoke-data'].includes(e.name)) continue; walk(p); continue; }
      out.push(path.relative(base || dir, p));
    }
  };
  walk(dir);
  return out.sort();
}

// Verify every listed file on disk (exists, non-empty). Throws on
// the first missing/empty file — a build never claims files it
// does not have.
function verifyFiles(dir, relPaths) {
  return relPaths.map((rel) => {
    const v = verifyFile(path.join(dir, rel));
    return { path: rel, bytes: v.bytes, lines: v.lines };
  });
}

// One deliverable file for the whole project: tar.gz of the project
// dir (node_modules / .venv / runtime data excluded — they are
// re-created by npm install on the target machine).
async function tarGz(dir, outPath) {
  const parent = path.dirname(dir);
  const base = path.basename(dir);
  const r = await run('tar', [
    '--exclude=node_modules', '--exclude=.venv', '--exclude=data',
    '--exclude=.smoke-data', '--exclude=__pycache__',
    '-czf', outPath, '-C', parent, base,
  ], { timeoutMs: 120000 });
  if (r.code !== 0) throw new Error(`ساخت فایل تحویلی نشد: ${(r.stderr || r.stdout || '').trim().slice(0, 300)}`);
  return verifyFile(outPath);
}

function nodeCheckFile(file) {
  return new Promise((resolve) => {
    execFile(process.execPath, ['--check', file], { timeout: 30000 }, (err, stdout, stderr) => {
      if (err) resolve({ ok: false, error: (stderr || err.message).trim().slice(0, 400) });
      else resolve({ ok: true });
    });
  });
}

async function pyCompileFile(file) {
  const r = await run('python3', ['-m', 'py_compile', file], { timeoutMs: 60000 });
  if (r.code !== 0) return { ok: false, error: (r.stderr || r.stdout || '').trim().slice(0, 400) };
  return { ok: true };
}

// Syntax-check a file by extension after an edit (or after a build).
async function syntaxCheckFile(file) {
  if (/\.js$/.test(file)) return nodeCheckFile(file);
  if (/\.py$/.test(file)) return pyCompileFile(file);
  if (/\.html?$/.test(file)) {
    const html = fs.readFileSync(file, 'utf8');
    for (const s of extractScripts(html)) {
      if (s.module) continue;
      const c = await nodeCheck(s.code);
      if (!c.ok) return c;
    }
    return { ok: true };
  }
  return { ok: true, skipped: 'no syntax check for this type' };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function httpGet(url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal: ctrl.signal });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'timeout' : String(err.message || err).slice(0, 200) };
  } finally { clearTimeout(timer); }
}

function plainReceipt(receipt) {
  return { label: receipt.label, ran: receipt.ran, tools: receipt.tools };
}

// LIVE PROGRESS (umbrella order 2026-12-02 00:12): every long task
// reports what it is doing, moment by moment, through the caller's
// onProgress hook — the presentation layer (presentation.js /
// server.js, owned by the presentation worker) renders it as the live
// status message (Thinking/Searching/Working, edited in place, with
// a Stop button). This module builds NO status UI of its own: it only
// EMITS the events. A failing hook never breaks the build.
function progress(opts, phase, step, detail) {
  if (opts && typeof opts.onProgress === 'function') {
    try { opts.onProgress({ phase, step, detail: detail || '' }); } catch { /* ignore */ }
  }
}

// A build result the /skill handler can deliver: `out` is the real
// file on disk (sent as a document), `output` the short Persian
// summary. `files` is the verified file list with sizes.
// A build result the /skill handler can deliver: `out` is the real
// file on disk (sent as a document), `output` the short Persian
// summary. `files` is the verified file list with sizes.
//
// HONESTY RULE (user order 2026-12-01 00:08 — no exceptions): the
// `output` success message is composed ONLY after verification, from
// verified facts. `verification` is the evidence, always attached:
//   tools   — every real tool that ran (names, in order),
//   files   — every output file verified on disk (path + bytes),
//   skipped — every step that did NOT run, with the plain reason.
// A result whose verification.skipped lists a step NEVER claims that
// step in `output`. A failed result has out=null — nothing is sent
// as if it were done.
function buildResult({ ok, kind, out, output, dir, files, steps, receipt, error, step, needsConfirm, skipped, extra }) {
  const verifiedFiles = (files || []).map((f) => ({ path: f.path, bytes: f.bytes }));
  const tools = receipt ? plainReceipt(receipt).tools.map((t) => t.name) : [];
  return {
    ok, kind, out: out || null, output: output || '', dir: dir || null,
    files: files || [], steps: steps || [],
    receipt: receipt ? plainReceipt(receipt) : null,
    error: error || null, step: step || null, needsConfirm: !!needsConfirm,
    verification: { tools, files: verifiedFiles, skipped: skipped || [] },
    ...(extra || {}),
  };
}

// ---------------------------------------------------------------------------
// Telegram bots
// ---------------------------------------------------------------------------

const BOT_PLATFORMS = {
  telegraf: { template: 'bot-telegraf', entry: 'bot.js', lang: 'node', dep: 'telegraf', depMB: 10 },
  'node-telegram-bot-api': { template: 'bot-node-telegram', entry: 'bot.js', lang: 'node', dep: 'node-telegram-bot-api', depMB: 15 },
  'python-telegram-bot': { template: 'bot-python-telegram', entry: 'bot.py', lang: 'python', dep: 'python-telegram-bot', depMB: 60 },
  zerodep: { template: null, entry: 'bot.js', lang: 'node', dep: null, depMB: 0 },
};

// Run a bot with a FAKE token and prove it really executes: it must
// reach Telegram and fail with an auth error (401 / Unauthorized /
// InvalidToken), or print its poll failure. A bot that exits 0
// without touching the network, or hangs silently, FAILS the smoke
// test. The fake token never leaves this function.
async function smokeRunBot(entry, cwd, lang) {
  const fakeToken = '123456:FAKE-TOKEN-FOR-SMOKE-TEST-ONLY';
  const env = { ...process.env, TELEGRAM_BOT_TOKEN: fakeToken };
  const cmd = lang === 'python' ? 'python3' : process.execPath;
  const args = lang === 'python' ? [entry] : [entry];
  // For python bots the venv (when installDeps ran) is preferred.
  const venvPy = path.join(cwd, '.venv', 'bin', 'python');
  const useCmd = lang === 'python' && fs.existsSync(venvPy) ? venvPy : cmd;
  return new Promise((resolve) => {
    const child = spawn(useCmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let done = false;
    const hitRe = /401|unauthorized|invalid token|ETELEGRAM|polling_error|poll failed|Forbidden/i;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { child.kill('SIGKILL'); } catch { /* already dead */ }
      resolve(result);
    };
    const collect = (d) => {
      out += String(d);
      if (out.length > 20000) out = out.slice(-20000);
      // Resolve as soon as the bot proves it reached Telegram —
      // no need to wait out the whole timeout.
      if (hitRe.test(out)) {
        finish({ ok: true, detail: 'bot ran and reached Telegram (auth failed as expected with the fake token)', output: out.slice(-500) });
      }
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => { child.kill('SIGKILL'); }, 45000);
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (done) return;
      done = true;
      const hitApi = hitRe.test(out);
      if (hitApi) resolve({ ok: true, detail: `bot ran and reached Telegram (auth failed as expected with the fake token; exit ${code})`, output: out.slice(-500) });
      else resolve({ ok: false, error: `bot did not reach Telegram as expected (exit ${code}). Output: ${out.slice(-500) || '(empty)'}` });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      finish({ ok: false, error: `bot did not start: ${err.message}` });
    });
  });
}

async function buildBot(opts = {}) {
  const receipt = createReceipt('build-bot');
  const steps = [];
  const skipped = [];
  const platform = String(opts.platform || 'telegraf').toLowerCase().replace(/_/g, '-');
  const spec = BOT_PLATFORMS[platform];
  const name = slug(opts.name || 'my-bot');
  const title = titleOf(opts.name || 'my-bot');
  const root = opts.outDir || path.join(BUILD_ROOT_DEFAULT, 'bots');
  const dir = path.join(root, name);
  const fail = (step, error) => buildResult({ ok: false, kind: 'bot', dir, steps, receipt, error, step, skipped });
  // APPROVAL GATE (user 2026-12-02 00:20): an install (npm/pip) is
  // consequential — it proposes first (تایید/لغو) and runs only on
  // the user's tap. Without confirmed, NOTHING runs: the proposal
  // covers the whole build and the تایید replay (skill-confirm,
  // confirmed:true) runs it once — no second confirmation round.
  if (opts.installDeps && spec && spec.dep && !opts.confirmed && !opts.confirm) {
    const free = diskFreeGB(dir);
    const detail = `نصب «${spec.dep}» (~${spec.depMB} مگابایت؛ دیسک آزاد ${free} گیگ) برای ربات «${name}» (${platform}). بعد از تایید: اسکلت + نصب + تست دود اجرا می‌شود و فایل تحویلی می‌آید.`;
    return buildResult({
      ok: false, kind: 'bot', dir, steps, receipt, needsConfirm: true,
      error: detail, step: 'install-deps',
      extra: { confirmDetail: detail, install: { dep: spec.dep, sizeMB: spec.depMB, freeGB: free }, resume: { platform, name, installDeps: true } },
    });
  }
  progress(opts, 'ساختن', 'start', `ربات «${name}» (${platform}) — ساختن شروع شد`);
  try {
    if (!spec) {
      return fail('platform', `پلتفرم ربات «${platform}» پشتیبانی نمی‌شود. پلتفرم‌ها: ${Object.keys(BOT_PLATFORMS).join('، ')}.`);
    }
    // 1 — scaffold (real files on disk).
    receipt.markTool('scaffold');
    fs.mkdirSync(dir, { recursive: true });
    if (spec.template) {
      copyTemplate(path.join(TEMPLATES_DIR, spec.template), dir, { NAME: name, TITLE: title });
    } else {
      fs.writeFileSync(path.join(dir, 'bot.js'), dev.buildBotScaffold(name), 'utf8');
      fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '0.1.0', private: true, main: 'bot.js', scripts: { start: 'node bot.js' }, description: 'Telegram bot, zero dependencies (generated by Mini-Hermes).' }, null, 2) + '\n', 'utf8');
      fs.writeFileSync(path.join(dir, '.env.example'), '# Copy to .env and fill in — NEVER commit .env\nTELEGRAM_BOT_TOKEN=\n', 'utf8');
      fs.writeFileSync(path.join(dir, 'README.md'), `# ${name} — Telegram bot (zero dependencies)\n\nGenerated by Mini-Hermes BUILD-PLATFORMS. Pure Node (global fetch), no npm install needed.\n\n\`\`\`bash\ncp .env.example .env   # put your BotFather token in .env\nnpm start\n\`\`\`\n`, 'utf8');
    }
    // .env.example must never become a real .env with a token in it.
    steps.push({ name: 'scaffold', ok: true, detail: `template ${spec.template || 'zerodep (dev.buildBotScaffold)'} written to ${dir}` });
    // 2 — syntax check (real).
    receipt.markTool(spec.lang === 'python' ? 'py_compile' : 'node-check');
    const entryFile = path.join(dir, spec.entry);
    const check = spec.lang === 'python' ? await pyCompileFile(entryFile) : await nodeCheckFile(entryFile);
    if (!check.ok) return fail('syntax-check', `خطای سینتکس در ${spec.entry}: ${check.error}`);
    steps.push({ name: 'syntax-check', ok: true, detail: `${spec.entry} passed ${spec.lang === 'python' ? 'python -m py_compile' : 'node --check'}` });
    // 3 — dependency install (only when asked; disk-guarded).
    if (opts.installDeps && spec.dep) {
      progress(opts, 'نصب', 'install-deps', `نصب ${spec.dep}…`);
      const guard = diskGuard(spec.depMB * 4, `npm/pip install ${spec.dep}`, dir);
      if (!guard.ok) return fail('disk-guard', guard.error);
      receipt.markTool('install-deps');
      let inst;
      if (spec.lang === 'python') {
        inst = await run('python3', ['-m', 'venv', '.venv'], { cwd: dir, timeoutMs: 120000 });
        if (inst.code !== 0) return fail('install-deps', `ساخت venv نشد: ${(inst.stderr || inst.stdout).trim().slice(0, 300)}`);
        inst = await run(path.join(dir, '.venv', 'bin', 'pip'), ['install', '-q', '--disable-pip-version-check', '-r', 'requirements.txt'], { cwd: dir, timeoutMs: 1200000 });
      } else {
        inst = await run('npm', ['install', '--no-audit', '--no-fund'], { cwd: dir, timeoutMs: 900000 });
      }
      if (inst.code !== 0) return fail('install-deps', `نصب وابستگی (${spec.dep}) نشد: ${(inst.stderr || inst.stdout).trim().slice(0, 400)}`);
      steps.push({ name: 'install-deps', ok: true, detail: `${spec.dep} installed in ${dir}` });
    } else if (opts.installDeps) {
      steps.push({ name: 'install-deps', ok: true, detail: 'zero-dependency scaffold — nothing to install' });
    } else {
      skipped.push('install-deps: skipped in this run — run npm install (or pip install -r requirements.txt) inside the project before starting the bot');
      steps.push({ name: 'install-deps', ok: true, detail: 'skipped (installDeps not requested — run npm/pip install in the project before starting it)' });
    }
    // 4 — smoke run with a fake token (only when deps are installed
    // or the scaffold is zero-dep: otherwise the run would fail on
    // a missing module, not on real code).
    const canSmoke = !spec.dep || !!opts.installDeps || platform === 'zerodep';
    if (opts.smoke !== false && canSmoke) {
      receipt.markTool('smoke-run');
      progress(opts, 'تست', 'smoke-run', 'ربات با توکن جعلی اجرا می‌شود تا ثابت شود واقعاً کار می‌کند…');
      const smoke = await smokeRunBot(spec.entry, dir, spec.lang);
      if (!smoke.ok) return fail('smoke-run', smoke.error);
      steps.push({ name: 'smoke-run', ok: true, detail: smoke.detail });
    } else {
      skipped.push('smoke-run: skipped — dependencies not installed in this run, so the bot cannot be executed yet (syntax check passed)');
      steps.push({ name: 'smoke-run', ok: true, detail: 'skipped — dependencies not installed in this run, so the bot cannot be executed yet (syntax check passed)' });
    }
    // 5 — verify every file on disk, then the deliverable.
    receipt.markTool('verify');
    const rel = listFilesRecursive(dir, dir);
    const files = verifyFiles(dir, rel);
    const outPath = path.join(root, `${name}.tar.gz`);
    const delivered = await tarGz(dir, outPath);
    receipt.finish(outPath);
    steps.push({ name: 'verify', ok: true, detail: `${files.length} files verified on disk; deliverable ${path.basename(outPath)} (${delivered.bytes} bytes)` });
    return buildResult({
      ok: true, kind: 'bot', out: outPath, dir, files, steps, receipt, skipped,
      output: `ربات «${name}» (${platform}) ساخته شد — ${files.length} فایل، همه روی دیسک تایید شدند. فایل تحویلی: ${name}.tar.gz. برای اجرا: توکن را از BotFather بگیر، در .env بگذار، بعد npm start (یا python bot.py).${skipped.length ? ` انجام نشد: ${skipped.join('؛ ')}.` : ''}`,
      // CONTEXTUAL ACTIONS (umbrella order 2026-12-02 00:12): only
      // follow-ups that really run, as { label, skill, args } for
      // runSkill. The presentation worker renders these as the buttons
      // under the build message — never a fixed grid, never a dead
      // button. Deploy actions return needsConfirm and ask first.
      extra: { platform, entry: spec.entry, actions: [
        { label: 'ساخت دوباره', skill: 'build-apps-bots-scripts', args: { name, platform } },
        { label: 'پوش به git', skill: 'github', args: { action: 'push', dir } },
      ] },
    });
  } catch (err) {
    return fail('build', String(err.message || err));
  }
}

// ---------------------------------------------------------------------------
// Websites
// ---------------------------------------------------------------------------

async function buildSite(opts = {}) {
  const receipt = createReceipt('build-site');
  const steps = [];
  const kind = String(opts.kind || 'single').toLowerCase();
  const title = titleOf(opts.title || opts.name || 'سایت من');
  const name = slug(opts.title || opts.name || 'my-site');
  const root = opts.outDir || path.join(BUILD_ROOT_DEFAULT, 'sites');
  const dir = path.join(root, name);
  const fail = (step, error) => buildResult({ ok: false, kind: 'site', dir, steps, receipt, error, step });
  // APPROVAL GATE (user 2026-12-02 00:20): a Vite build installs npm
  // packages (~37 مگابایت اندازه‌گیری‌شده: vite + rollup + esbuild) —
  // proposes first, runs only on تایید. Single-file sites install
  // nothing and need no approval.
  if (kind === 'vite' && !opts.confirmed && !opts.confirm) {
    const free = diskFreeGB(dir);
    const detail = `ساخت سایت Vite «${title}» نیاز به نصب Vite دارد (~37 مگابایت؛ دیسک آزاد ${free} گیگ). بعد از تایید: npm install + vite build واقعی اجرا می‌شود و فایل تحویلی می‌آید.`;
    return buildResult({
      ok: false, kind: 'site', dir, steps, receipt, needsConfirm: true,
      error: detail, step: 'install-deps',
      extra: { confirmDetail: detail, install: { dep: 'vite', sizeMB: 37, freeGB: free }, resume: { kind: 'vite', title } },
    });
  }
  progress(opts, 'ساختن', 'start', `سایت «${title}» (${kind}) — ساختن شروع شد`);
  try {
    // Single-file site (dev.buildSite: landing/blog, zero deps).
    if (kind === 'single' || kind === 'landing' || kind === 'blog') {
      receipt.markTool('scaffold');
      fs.mkdirSync(dir, { recursive: true });
      const html = kind === 'single'
        ? fs.readFileSync(path.join(TEMPLATES_DIR, 'site-single', 'index.html'), 'utf8').split('{{TITLE}}').join(title)
        : dev.buildSite(title, kind);
      const file = path.join(dir, 'index.html');
      fs.writeFileSync(file, html, 'utf8');
      steps.push({ name: 'scaffold', ok: true, detail: `single-file site (${kind}) written to ${file}` });
      receipt.markTool('node-check');
      const check = await syntaxCheckFile(file);
      if (!check.ok) return fail('syntax-check', `خطای سینتکس در سایت: ${check.error}`);
      steps.push({ name: 'syntax-check', ok: true, detail: 'inline scripts passed node --check' });
      // Serve it for real and fetch it (proves the page loads).
      receipt.markTool('serve-check');
      const port = await freePort();
      const srv = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
      let served = null;
      try {
        for (let i = 0; i < 20; i++) {
          await new Promise((r) => setTimeout(r, 500));
          const got = await httpGet(`http://127.0.0.1:${port}/index.html`, 5000);
          if (got.ok || got.status) { served = got; break; }
        }
      } finally { srv.kill('SIGKILL'); }
      if (!served || served.status !== 200 || !served.text.includes(title)) {
        return fail('serve-check', `صفحه‌ی سایت با HTTP 200 بالا نیامد (status: ${served ? served.status : 'no answer'}).`);
      }
      steps.push({ name: 'serve-check', ok: true, detail: `served locally, GET /index.html -> 200, title present (${served.text.length} bytes)` });
      receipt.markTool('verify');
      const files = verifyFiles(dir, ['index.html']);
      receipt.finish(file);
      steps.push({ name: 'verify', ok: true, detail: `index.html verified on disk (${files[0].bytes} bytes)` });
      return buildResult({
        ok: true, kind: 'site', out: file, dir, files, steps, receipt,
        output: `سایت تک‌فایل «${title}» ساخته شد — index.html (${files[0].bytes} بایت)، با HTTP 200 تست شد و آماده‌ی ارسال است.`,
        extra: { siteKind: kind, actions: [
          { label: 'ساخت دوباره', skill: 'website-building', args: { title, kind: 'single' } },
          { label: 'دیپلوی Pages', skill: 'website-launch-hosting', args: { action: 'pages', dir, project: title } },
          { label: 'پوش به git', skill: 'github', args: { action: 'push', dir } },
        ] },
      });
    }
    // Vite site (multi-file, real build).
    if (kind === 'vite') {
      const guard = diskGuard(250, 'vite install + build', dir);
      if (!guard.ok) return fail('disk-guard', guard.error);
      receipt.markTool('scaffold');
      copyTemplate(path.join(TEMPLATES_DIR, 'site-vite'), dir, { NAME: name, TITLE: title });
      // Deploy scripts are generated into the project, not run here.
      fs.writeFileSync(path.join(dir, 'deploy-pages.sh'), deployPagesScript(name), 'utf8');
      fs.writeFileSync(path.join(dir, 'deploy-git.sh'), deployGitScript(), 'utf8');
      steps.push({ name: 'scaffold', ok: true, detail: `Vite template written to ${dir}` });
      receipt.markTool('install-deps');
      progress(opts, 'نصب', 'install-deps', 'نصب Vite…');
      const inst = await run('npm', ['install', '--no-audit', '--no-fund'], { cwd: dir, timeoutMs: 900000 });
      if (inst.code !== 0) return fail('install-deps', `نصب Vite نشد: ${(inst.stderr || inst.stdout).trim().slice(0, 400)}`);
      steps.push({ name: 'install-deps', ok: true, detail: 'npm install finished in the project' });
      receipt.markTool('vite-build');
      progress(opts, 'تست', 'vite-build', 'ساخت Vite در حال اجراست…');
      const built = await run('npx', ['vite', 'build'], { cwd: dir, timeoutMs: 300000 });
      if (built.code !== 0) return fail('vite-build', `ساخت Vite نشد: ${(built.stderr || built.stdout).trim().slice(0, 500)}`);
      const distIndex = path.join(dir, 'dist', 'index.html');
      if (!fs.existsSync(distIndex)) return fail('vite-build', 'خروجی Vite ساخته نشد: dist/index.html نیست.');
      steps.push({ name: 'vite-build', ok: true, detail: `vite build finished; dist/index.html exists (${fs.statSync(distIndex).size} bytes)` });
      receipt.markTool('serve-check');
      const port = await freePort();
      const srv = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: path.join(dir, 'dist'), stdio: ['ignore', 'pipe', 'pipe'] });
      let served = null;
      try {
        for (let i = 0; i < 20; i++) {
          await new Promise((r) => setTimeout(r, 500));
          const got = await httpGet(`http://127.0.0.1:${port}/index.html`, 5000);
          if (got.ok || got.status) { served = got; break; }
        }
      } finally { srv.kill('SIGKILL'); }
      if (!served || served.status !== 200) return fail('serve-check', `خروجی ساخته‌شده با HTTP 200 بالا نیامد (status: ${served ? served.status : 'no answer'}).`);
      steps.push({ name: 'serve-check', ok: true, detail: `dist served locally, GET /index.html -> 200 (${served.text.length} bytes)` });
      receipt.markTool('verify');
      const rel = listFilesRecursive(dir, dir);
      const files = verifyFiles(dir, rel);
      const outPath = path.join(root, `${name}.tar.gz`);
      const delivered = await tarGz(dir, outPath);
      receipt.finish(outPath);
      steps.push({ name: 'verify', ok: true, detail: `${files.length} files verified on disk; deliverable ${path.basename(outPath)} (${delivered.bytes} bytes)` });
      return buildResult({
        ok: true, kind: 'site', out: outPath, dir, files, steps, receipt,
        output: `سایت Vite «${title}» ساخته شد — npm install + vite build واقعی انجام شد و خروجی dist با HTTP 200 تست شد. فایل تحویلی: ${name}.tar.gz. برای انتشار: bash deploy-pages.sh (توکن Cloudflare را خودت می‌دهی).`,
        extra: { siteKind: 'vite', actions: [
          { label: 'ساخت دوباره', skill: 'website-building', args: { title, kind: 'vite' } },
          { label: 'دیپلوی Pages', skill: 'website-launch-hosting', args: { action: 'pages', dir, project: title } },
          { label: 'پوش به git', skill: 'github', args: { action: 'push', dir } },
        ] },
      });
    }
    return fail('kind', `نوع سایت «${kind}» پشتیبانی نمی‌شود. نوع‌ها: single، landing، blog، vite.`);
  } catch (err) {
    return fail('build', String(err.message || err));
  }
}

// ---------------------------------------------------------------------------
// Deploy scripts (generated INTO projects; run by the user or by
// deployGit/deployPages below — never with a stored token).
// ---------------------------------------------------------------------------

// Cloudflare Pages deploy. The token is NEVER in this file: it must
// be in the environment (CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID)
// when the script runs, or the script refuses plainly.
function deployPagesScript(projectName) {
  return `#!/bin/bash
# Deploy this project to Cloudflare Pages (generated by Mini-Hermes).
# Needs: CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID in the environment.
# The token comes from YOU (Cloudflare dashboard -> API Tokens) — it is
# never stored in this repo. Without it the script stops here.
set -u
if [ -z "\${CLOUDFLARE_API_TOKEN:-}" ] || [ -z "\${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  echo "DEPLOY REFUSED: CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID is not set."
  echo "Create a token at https://dash.cloudflare.com/profile/api-tokens"
  echo "(template: Edit Cloudflare Workers) and export it, then re-run."
  exit 1
fi
# Build first when this project has a build step.
if [ -f package.json ] && grep -q '"build"' package.json; then
  npm run build || exit 1
  DIST="dist"
else
  DIST="."
fi
npx --no-install wrangler pages deploy "$DIST" --project-name="${projectName}" --commit-dirty=true
`;
}

function deployGitScript() {
  return `#!/bin/bash
# Push this project to git (generated by Mini-Hermes).
# Usage: bash deploy-git.sh "commit message"
# Refuses when there is no remote yet — set one first:
#   git remote add origin <url>
set -u
MSG="\${1:-update}"
git rev-parse --git-dir >/dev/null 2>&1 || { echo "DEPLOY REFUSED: not a git repository."; exit 1; }
git remote >/dev/null 2>&1 || true
if [ -z "$(git remote)" ]; then
  echo "DEPLOY REFUSED: no git remote set. Run: git remote add origin <url>"
  exit 1
fi
git add -A
git commit -m "$MSG" 2>/dev/null || echo "(nothing new to commit)"
git push
`;
}

// ---------------------------------------------------------------------------
// Apps (Node / Python) — scaffold -> install -> real smoke test
// ---------------------------------------------------------------------------

async function buildApp(opts = {}) {
  const receipt = createReceipt('build-app');
  const steps = [];
  const stack = String(opts.stack || 'node').toLowerCase();
  const name = slug(opts.name || 'my-app');
  const title = titleOf(opts.name || 'my-app');
  const root = opts.outDir || path.join(BUILD_ROOT_DEFAULT, 'apps');
  const dir = path.join(root, name);
  const fail = (step, error) => buildResult({ ok: false, kind: 'app', dir, steps, receipt, error, step });
  // APPROVAL GATE (user 2026-12-02 00:20): the Node app installs
  // better-sqlite3 (~27 مگابایت اندازه‌گیری‌شده) — proposes first,
  // runs only on تایید. The Python app is stdlib-only and needs no
  // approval.
  if (stack === 'node' && !opts.confirmed && !opts.confirm) {
    const free = diskFreeGB(dir);
    const detail = `ساخت اپ «${name}» (Node) نیاز به نصب better-sqlite3 دارد (~27 مگابایت؛ دیسک آزاد ${free} گیگ). بعد از تایید: نصب + تست دود واقعی اجرا می‌شود و فایل تحویلی می‌آید.`;
    return buildResult({
      ok: false, kind: 'app', dir, steps, receipt, needsConfirm: true,
      error: detail, step: 'install-deps',
      extra: { confirmDetail: detail, install: { dep: 'better-sqlite3', sizeMB: 27, freeGB: free }, resume: { stack, name } },
    });
  }
  progress(opts, 'ساختن', 'start', `اپ «${name}» (${stack}) — ساختن شروع شد`);
  try {
    if (stack !== 'node' && stack !== 'python') {
      return fail('stack', `استک «${stack}» پشتیبانی نمی‌شود. استک‌ها: node، python.`);
    }
    const guard = diskGuard(stack === 'node' ? 60 : 20, `${stack} app install + smoke test`, dir);
    if (!guard.ok) return fail('disk-guard', guard.error);
    // 1 — scaffold.
    receipt.markTool('scaffold');
    copyTemplate(path.join(TEMPLATES_DIR, stack === 'node' ? 'app-node' : 'app-python'), dir, { NAME: name, TITLE: title });
    fs.copyFileSync(path.join(TEMPLATES_DIR, 'db', 'schema.sql'), path.join(dir, 'schema.sql'));
    fs.writeFileSync(path.join(dir, 'deploy-git.sh'), deployGitScript(), 'utf8');
    steps.push({ name: 'scaffold', ok: true, detail: `${stack} app template + schema.sql written to ${dir}` });
    // 2 — syntax check.
    receipt.markTool(stack === 'node' ? 'node-check' : 'py_compile');
    const entry = stack === 'node' ? path.join(dir, 'server.js') : path.join(dir, 'app.py');
    const check = stack === 'node' ? await nodeCheckFile(entry) : await pyCompileFile(entry);
    if (!check.ok) return fail('syntax-check', `خطای سینتکس در ${path.basename(entry)}: ${check.error}`);
    const dbFile = stack === 'node' ? path.join(dir, 'db.js') : null;
    if (dbFile) {
      const dbCheck = await nodeCheckFile(dbFile);
      if (!dbCheck.ok) return fail('syntax-check', `خطای سینتکس در db.js: ${dbCheck.error}`);
    }
    steps.push({ name: 'syntax-check', ok: true, detail: `${path.basename(entry)}${dbFile ? ' + db.js' : ''} passed syntax check` });
    // 3 — install (Node only: better-sqlite3. Python is stdlib-only).
    if (stack === 'node') {
      receipt.markTool('install-deps');
      progress(opts, 'نصب', 'install-deps', 'نصب better-sqlite3…');
      const inst = await run('npm', ['install', '--no-audit', '--no-fund'], { cwd: dir, timeoutMs: 900000 });
      if (inst.code !== 0) return fail('install-deps', `نصب better-sqlite3 نشد: ${(inst.stderr || inst.stdout).trim().slice(0, 400)}`);
      steps.push({ name: 'install-deps', ok: true, detail: 'npm install finished (better-sqlite3)' });
    } else {
      steps.push({ name: 'install-deps', ok: true, detail: 'stdlib only — nothing to install' });
    }
    // 4 — the project's own smoke test, run for real (exit code
    // decides; it starts the server, POSTs a note, checks it back).
    receipt.markTool('smoke-test');
    progress(opts, 'تست', 'smoke-test', 'تست دود: سرور واقعاً بالا می‌آید و یادداشت ساخته و خوانده می‌شود…');
    const testCmd = stack === 'node' ? 'npm' : 'python3';
    const testArgs = stack === 'node' ? ['test'] : ['test_smoke.py'];
    const test = await run(testCmd, testArgs, { cwd: dir, timeoutMs: 120000 });
    if (test.code !== 0) {
      return fail('smoke-test', `تست دود (smoke test) برنامه رد شد: ${(test.stderr || test.stdout).trim().slice(0, 500)}`);
    }
    const smokeLine = (test.stdout || '').trim().split('\n').filter(Boolean).pop() || 'smoke test passed';
    steps.push({ name: 'smoke-test', ok: true, detail: smokeLine });
    // 5 — verify files + deliverable.
    receipt.markTool('verify');
    const rel = listFilesRecursive(dir, dir);
    const files = verifyFiles(dir, rel);
    const outPath = path.join(root, `${name}.tar.gz`);
    const delivered = await tarGz(dir, outPath);
    receipt.finish(outPath);
    steps.push({ name: 'verify', ok: true, detail: `${files.length} files verified on disk; deliverable ${path.basename(outPath)} (${delivered.bytes} bytes)` });
    return buildResult({
      ok: true, kind: 'app', out: outPath, dir, files, steps, receipt,
      output: `اپ «${name}» (${stack} + SQLite) ساخته شد — نصب وابستگی + تست دود واقعی (سرور بالا آمد، یادداشت ساخته و خوانده شد) انجام شد. فایل تحویلی: ${name}.tar.gz. اجرا: ${stack === 'node' ? 'npm install && npm start' : 'python3 app.py'}.`,
      extra: { stack, actions: [
        { label: 'ساخت دوباره', skill: 'film-apps-sites-bots', args: { title: name, kind: 'app', stack } },
        { label: 'پوش به git', skill: 'github', args: { action: 'push', dir } },
      ] },
    });
  } catch (err) {
    return fail('build', String(err.message || err));
  }
}

// ---------------------------------------------------------------------------
// Databases — SQLite is the default local store for built apps.
// ---------------------------------------------------------------------------

async function buildDb(opts = {}) {
  const receipt = createReceipt('build-db');
  const steps = [];
  const stack = String(opts.stack || 'python').toLowerCase();
  const name = slug(opts.name || 'app-db');
  const root = opts.outDir || path.join(BUILD_ROOT_DEFAULT, 'db');
  const dir = path.join(root, name);
  const fail = (step, error) => buildResult({ ok: false, kind: 'db', dir, steps, receipt, error, step });
  try {
    if (stack !== 'node' && stack !== 'python') {
      return fail('stack', `استک «${stack}» پشتیبانی نمی‌شود. استک‌ها: node، python.`);
    }
    receipt.markTool('scaffold');
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(TEMPLATES_DIR, 'db', 'schema.sql'), path.join(dir, 'schema.sql'));
    if (stack === 'node') {
      copyTemplate(path.join(TEMPLATES_DIR, 'app-node'), path.join(dir, 'app-node-ref'), { NAME: name, TITLE: name });
      // Keep only the store file as the deliverable reference.
      fs.copyFileSync(path.join(dir, 'app-node-ref', 'db.js'), path.join(dir, 'db.js'));
      fs.rmSync(path.join(dir, 'app-node-ref'), { recursive: true, force: true });
      fs.writeFileSync(path.join(dir, 'README.md'), `# ${name} — SQLite store (Node)\n\n\`db.js\` is the better-sqlite3 store from the Node app template (init / listNotes / addNote / deleteNote). Database file: \`data/app.db\` (created on first use). Schema: \`schema.sql\`.\n`, 'utf8');
    } else {
      fs.writeFileSync(path.join(dir, 'db.py'), `"""SQLite store (Python stdlib) — generated by Mini-Hermes."""
import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).resolve().parent / "app.db"
SCHEMA = Path(__file__).resolve().parent / "schema.sql"


def connect():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA.read_text())
    conn.commit()
    return conn


def add_note(title, body=""):
    conn = connect()
    cur = conn.execute("INSERT INTO notes (title, body) VALUES (?, ?)", (title, body))
    conn.commit()
    row = conn.execute("SELECT * FROM notes WHERE id = ?", (cur.lastrowid,)).fetchone()
    conn.close()
    return dict(row)


def list_notes():
    conn = connect()
    rows = conn.execute("SELECT * FROM notes ORDER BY id DESC").fetchall()
    conn.close()
    return [dict(r) for r in rows]
`, 'utf8');
      fs.writeFileSync(path.join(dir, 'README.md'), `# ${name} — SQLite store (Python)\n\n\`db.py\` is the sqlite3-stdlib store (connect / add_note / list_notes). Database file: \`app.db\` (created on first use). Schema: \`schema.sql\`.\n`, 'utf8');
    }
    steps.push({ name: 'scaffold', ok: true, detail: `schema.sql + ${stack === 'node' ? 'db.js' : 'db.py'} written to ${dir}` });
    // Real verification: actually open SQLite and run the schema.
    receipt.markTool('sqlite-verify');
    progress(opts, 'تست', 'sqlite-verify', 'اسکیما واقعاً در SQLite اجرا می‌شود…');
    if (stack === 'python') {
      const check = await pyCompileFile(path.join(dir, 'db.py'));
      if (!check.ok) return fail('syntax-check', `خطای سینتکس در db.py: ${check.error}`);
      const probe = await run('python3', ['-c', `import sys; sys.path.insert(0, ${JSON.stringify(dir)}); import db; n = db.add_note('smoke', 'smoke'); rows = db.list_notes(); assert rows and rows[0]['title'] == 'smoke', rows; print('sqlite ok:', n['id'])`], { timeoutMs: 60000 });
      if (probe.code !== 0) return fail('sqlite-verify', `SQLite با Python کار نکرد: ${(probe.stderr || probe.stdout).trim().slice(0, 400)}`);
      // The probe database is proof, not a deliverable — remove it.
      try { fs.rmSync(path.join(dir, 'app.db'), { force: true }); } catch { /* ignore */ }
      steps.push({ name: 'sqlite-verify', ok: true, detail: `python3 sqlite3: schema applied, note inserted + listed (${(probe.stdout || '').trim()})` });
    } else {
      const check = await nodeCheckFile(path.join(dir, 'db.js'));
      if (!check.ok) return fail('syntax-check', `خطای سینتکس در db.js: ${check.error}`);
      // better-sqlite3 may not be installed in the bot env: verify
      // the SQL itself with Python (same engine, same file), and
      // say exactly which half ran.
      const probe = await run('python3', ['-c', `import sqlite3; c = sqlite3.connect(':memory:'); c.executescript(open(${JSON.stringify(path.join(dir, 'schema.sql'))}).read()); c.execute("INSERT INTO notes (title) VALUES ('smoke')"); print('schema ok:', c.execute('SELECT title FROM notes').fetchone()[0])`], { timeoutMs: 60000 });
      if (probe.code !== 0) return fail('sqlite-verify', `اسکیما در SQLite اجرا نشد: ${(probe.stderr || probe.stdout).trim().slice(0, 400)}`);
      const nodeProbe = await run('node', ['-e', `try { require('better-sqlite3'); console.log('better-sqlite3 present in this project'); } catch (e) { console.log('better-sqlite3 NOT installed in this project'); }`], { cwd: dir, timeoutMs: 30000 });
      steps.push({ name: 'sqlite-verify', ok: true, detail: `schema executed in real SQLite (${(probe.stdout || '').trim()}); db.js passed node --check; ${(nodeProbe.stdout || '').trim()} — run npm install in the project before using db.js` });
    }
    receipt.markTool('verify');
    const rel = listFilesRecursive(dir, dir);
    const files = verifyFiles(dir, rel.filter((f) => !f.endsWith('.db')));
    const outPath = path.join(root, `${name}.tar.gz`);
    const delivered = await tarGz(dir, outPath);
    receipt.finish(outPath);
    steps.push({ name: 'verify', ok: true, detail: `${files.length} files verified on disk; deliverable ${path.basename(outPath)} (${delivered.bytes} bytes)` });
    return buildResult({
      ok: true, kind: 'db', out: outPath, dir, files, steps, receipt,
      output: `دیتابیس SQLite «${name}» (${stack}) ساخته شد — اسکیما واقعاً در SQLite اجرا و یک رکورد نوشته و خوانده شد. فایل تحویلی: ${name}.tar.gz.`,
      extra: { stack },
    });
  } catch (err) {
    return fail('build', String(err.message || err));
  }
}

// ---------------------------------------------------------------------------
// Code editing — patch a file, then re-verify its syntax.
// ---------------------------------------------------------------------------

async function patchFile(opts = {}) {
  const receipt = createReceipt('patch-file');
  const steps = [];
  const file = String(opts.file || '').trim();
  const find = String(opts.find || '');
  const replace = opts.replace === undefined ? '' : String(opts.replace);
  const fail = (step, error) => buildResult({ ok: false, kind: 'patch', steps, receipt, error, step });
  try {
    if (!file) return fail('input', 'فایل را بده.');
    if (!find) return fail('input', 'متنِ پیدا‌کردنی (find) را بده.');
    let before;
    try { before = fs.readFileSync(file, 'utf8'); } catch { return fail('input', `فایل «${file}» پیدا نشد.`); }
    const occurrences = before.split(find).length - 1;
    if (occurrences === 0) return fail('patch', `متن «${find.slice(0, 80)}» در فایل پیدا نشد؛ چیزی عوض نشد.`);
    if (occurrences > 1 && !opts.replaceAll) {
      return fail('patch', `متن ${occurrences} بار در فایل هست؛ دقیق‌تر بگو کدام (یا replaceAll بگذار).`);
    }
    receipt.markTool('patch');
    const after = opts.replaceAll ? before.split(find).join(replace) : before.replace(find, replace);
    fs.writeFileSync(file, after, 'utf8');
    const changed = countChangedBlocks(before, after);
    steps.push({ name: 'patch', ok: true, detail: `${occurrences} occurrence(s) replaced; ${changed.changedBlocks} block(s) changed` });
    receipt.markTool('syntax-check');
    const check = await syntaxCheckFile(file);
    if (!check.ok) {
      fs.writeFileSync(file, before, 'utf8');
      return fail('syntax-check', `بعد از ویرایش سینتکس خراب شد — فایل به حالت قبل برگشت: ${check.error}`);
    }
    steps.push({ name: 'syntax-check', ok: true, detail: `${path.basename(file)} still passes syntax check after the edit` });
    receipt.markTool('verify');
    const verified = verifyFile(file);
    receipt.finish(file);
    steps.push({ name: 'verify', ok: true, detail: `${path.basename(file)} verified on disk (${verified.bytes} bytes, ${verified.lines} lines)` });
    return buildResult({
      ok: true, kind: 'patch', out: file, files: [{ path: file, bytes: verified.bytes, lines: verified.lines }], steps, receipt,
      output: `فایل «${path.basename(file)}» ویرایش شد — ${changed.changedBlocks} بخش عوض شد و سینتکس بعد از ویرایش سالم است. فایل تحویلی همان فایل است.`,
      extra: { changedBlocks: changed.changedBlocks },
    });
  } catch (err) {
    return fail('patch', String(err.message || err));
  }
}

// ---------------------------------------------------------------------------
// Deploy routes — prepared scripts the bot can RUN, only with the
// user's explicit confirm, and only with the user's own credentials.
// ---------------------------------------------------------------------------

async function deployGit(opts = {}) {
  const receipt = createReceipt('deploy-git');
  const steps = [];
  const dir = path.resolve(String(opts.dir || process.cwd()));
  const message = String(opts.message || 'update');
  const fail = (step, error) => buildResult({ ok: false, kind: 'deploy-git', dir, steps, receipt, error, step });
  const commands = ['git add -A', `git commit -m "${message}"`, 'git push'];
  if (!opts.confirm) {
    return buildResult({
      ok: false, kind: 'deploy-git', dir, steps, receipt, needsConfirm: true,
      error: 'دیپلوی بدون تایید تو انجام نمی‌شود. دستورهای آماده را ببین و با confirm تایید کن.',
      extra: { commands, note: 'git push فقط وقتی اجرا می‌شود که confirm داده شده باشد.' },
    });
  }
  try {
    receipt.markTool('git');
    const rev = await run('git', ['-C', dir, 'rev-parse', '--git-dir'], { timeoutMs: 30000 });
    if (rev.code !== 0) return fail('git', `«${dir}» مخزن git نیست.`);
    const remote = await run('git', ['-C', dir, 'remote'], { timeoutMs: 30000 });
    if (!remote.stdout.trim()) return fail('git', 'هیچ remoteای تنظیم نشده — اول بگو: git remote add origin <url>.');
    steps.push({ name: 'git-check', ok: true, detail: `repo ok, remote(s): ${remote.stdout.trim().split('\n').join(', ')}` });
    const status = await run('git', ['-C', dir, 'status', '--porcelain'], { timeoutMs: 30000 });
    if (!status.stdout.trim()) {
      return buildResult({ ok: true, kind: 'deploy-git', dir, steps, receipt, output: 'چیزی برای پوش نیست — درخت کاری تمیز است.', extra: { pushed: false } });
    }
    const add = await run('git', ['-C', dir, 'add', '-A'], { timeoutMs: 60000 });
    if (add.code !== 0) return fail('git-add', (add.stderr || add.stdout).trim().slice(0, 300));
    const commit = await run('git', ['-C', dir, 'commit', '-m', message], { timeoutMs: 60000 });
    if (commit.code !== 0 && !/nothing to commit/i.test(commit.stdout + commit.stderr)) {
      return fail('git-commit', (commit.stderr || commit.stdout).trim().slice(0, 300));
    }
    const push = await run('git', ['-C', dir, 'push'], { timeoutMs: 300000 });
    if (push.code !== 0) return fail('git-push', `push نشد: ${(push.stderr || push.stdout).trim().slice(0, 500)}`);
    const log = await run('git', ['-C', dir, 'log', '--oneline', '-1'], { timeoutMs: 30000 });
    receipt.requireTool();
    steps.push({ name: 'git-push', ok: true, detail: `pushed; HEAD: ${(log.stdout || '').trim()}` });
    return buildResult({
      ok: true, kind: 'deploy-git', dir, steps, receipt,
      output: `پوش شد — آخرین کامیت: ${(log.stdout || '').trim()}.`,
      extra: { pushed: true, head: (log.stdout || '').trim() },
    });
  } catch (err) {
    return fail('deploy', String(err.message || err));
  }
}

async function deployPages(opts = {}) {
  const receipt = createReceipt('deploy-pages');
  const steps = [];
  const dir = path.resolve(String(opts.dir || process.cwd()));
  const project = slug(opts.project || path.basename(dir));
  const fail = (step, error) => buildResult({ ok: false, kind: 'deploy-pages', dir, steps, receipt, error, step });
  const commands = [
    'export CLOUDFLARE_API_TOKEN=... (توکن را خودت می‌دهی — هرگز اینجا نوشته نمی‌شود)',
    'export CLOUDFLARE_ACCOUNT_ID=...',
    `npx wrangler pages deploy ${dir} --project-name=${project}`,
  ];
  if (!opts.confirm) {
    return buildResult({
      ok: false, kind: 'deploy-pages', dir, steps, receipt, needsConfirm: true,
      error: 'دیپلوی بدون تایید تو انجام نمی‌شود. دستورهای آماده را ببین و با confirm تایید کن.',
      extra: { commands, note: 'توکن Cloudflare را خودت از داشبورد می‌گیری و با transient-secrets می‌دهی.' },
    });
  }
  try {
    // Tokens come from the user at run time — never from a file here.
    if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) {
      return fail('token', 'توکن Cloudflare نیست (CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID). توکن را از داشبورد Cloudflare بگیر و با جریان امن رازها بده؛ بدون آن دیپلوی نمی‌کنم و توکنی هم حدس نمی‌زنم.');
    }
    if (!fs.existsSync(dir)) return fail('input', `پوشه‌ی «${dir}» پیدا نشد.`);
    // Wrangler: prefer the repo install; else pinned npx (disk-guarded).
    receipt.markTool('wrangler-check');
    let wrangler = ['npx', '--no-install', 'wrangler'];
    const v = await run('npx', ['--no-install', 'wrangler', '--version'], { cwd: __dirname, timeoutMs: 60000 });
    if (v.code !== 0) {
      const guard = diskGuard(400, 'wrangler on-demand (npx)', __dirname);
      if (!guard.ok) return fail('disk-guard', guard.error);
      wrangler = ['npx', '--yes', 'wrangler@4.170.0'];
      const v2 = await run('npx', ['--yes', 'wrangler@4.170.0', '--version'], { cwd: dir, timeoutMs: 600000 });
      if (v2.code !== 0) return fail('wrangler', `wrangler در دسترس نیست: ${(v2.stderr || v2.stdout).trim().slice(0, 300)}`);
    }
    steps.push({ name: 'wrangler-check', ok: true, detail: `wrangler available (${(v.stdout || '').trim() || 'via npx wrangler@4.170.0'})` });
    receipt.markTool('wrangler-deploy');
    progress(opts, 'دیپلوی', 'wrangler-deploy', `دیپلوی به Cloudflare Pages (پروژه‌ی ${project})…`);
    const distDir = fs.existsSync(path.join(dir, 'dist')) ? path.join(dir, 'dist') : dir;
    const dep = await run(wrangler[0], [...wrangler.slice(1), 'pages', 'deploy', distDir, '--project-name', project, '--commit-dirty=true'], { cwd: dir, timeoutMs: 600000 });
    const out = (dep.stdout || '') + '\n' + (dep.stderr || '');
    if (dep.code !== 0) return fail('wrangler-deploy', `دیپلوی Pages نشد: ${out.trim().slice(-600)}`);
    const m = out.match(/https:\/\/[^\s]+\.pages\.dev/);
    if (!m) return fail('wrangler-deploy', `wrangler تمام شد ولی آدرس pages.dev در خروجی پیدا نشد. خروجی: ${out.trim().slice(-400)}`);
    const url = m[0];
    steps.push({ name: 'wrangler-deploy', ok: true, detail: `deployed to ${url}` });
    // Verify the live URL for real — a deploy is only claimed when
    // the URL answers.
    receipt.markTool('url-check');
    let check = null;
    for (let i = 0; i < 6; i++) {
      check = await httpGet(url, 20000);
      if (check.ok || (check.status && check.status < 500)) break;
      await new Promise((r) => setTimeout(r, 5000));
    }
    if (!check || !check.ok) {
      return fail('url-check', `دیپلوی انجام شد (${url}) ولی آدرس جواب 200 نداد (status: ${check ? check.status : 'no answer'}). آدرس را خودت هم چک کن.`);
    }
    receipt.requireTool();
    steps.push({ name: 'url-check', ok: true, detail: `GET ${url} -> ${check.status}` });
    return buildResult({
      ok: true, kind: 'deploy-pages', dir, steps, receipt,
      output: `سایت روی Cloudflare Pages بالا آمد: ${url} (HTTP ${check.status} تایید شد).`,
      extra: { url, httpStatus: check.status, project },
    });
  } catch (err) {
    return fail('deploy', String(err.message || err));
  }
}

// ---------------------------------------------------------------------------
// App analysis — give it an APK or a web-app URL, get back what was
// asked for (endpoints, assets, data), as real files on disk.
// ---------------------------------------------------------------------------

const ENDPOINT_RES = [
  /https?:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?\/[^\s"'`<>\\]+/g,
  /(?:fetch|axios\.(?:get|post|put|delete|patch)|XMLHttpRequest)\s*\(\s*['"`]([^'"`]+)['"`]/g,
  /['"`](\/api\/[a-zA-Z0-9/_\-.?=&%]+)['"`]/g,
  /['"`](\/[a-z0-9\-_/]{2,80}\.(?:json|php|graphql))['"`]/gi,
];

function extractEndpoints(text) {
  const found = new Set();
  for (const re of ENDPOINT_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const v = (m[1] || m[0] || '').trim();
      if (!v || v.length > 400) continue;
      if (/\.(js|css|png|jpg|jpeg|gif|svg|webp|woff2?|ttf|ico|map)(\?|#|$)/i.test(v)) continue;
      found.add(v);
    }
  }
  return [...found].sort();
}

async function analyzeWebApp(opts = {}) {
  const receipt = createReceipt('analyze-webapp');
  const steps = [];
  const skipped = [];
  const url = String(opts.url || '').trim();
  const root = opts.outDir || path.join(BUILD_ROOT_DEFAULT, 'analysis');
  const dir = path.join(root, `web-${Date.now()}`);
  const fail = (step, error) => buildResult({ ok: false, kind: 'analyze-webapp', dir, steps, receipt, error, step, skipped });
  progress(opts, 'تحلیل', 'start', `وب‌اپ ${url} — تحلیل شروع شد`);
  try {
    if (!/^https?:\/\//.test(url)) return fail('input', 'آدرس وب‌اپ را بده (http(s)://...).');
    fs.mkdirSync(dir, { recursive: true });
    // 1 — fetch the page for real.
    receipt.markTool('fetch');
    const page = await httpGet(url, 30000);
    if (!page.ok) return fail('fetch', `صفحه باز نشد (HTTP ${page.status || page.error || 'no answer'}).`);
    const html = page.text || '';
    fs.writeFileSync(path.join(dir, 'page.html'), html, 'utf8');
    steps.push({ name: 'fetch', ok: true, detail: `GET ${url} -> ${page.status}, ${html.length} bytes saved as page.html` });
    // 2 — collect the bundles it loads.
    const origin = new URL(url).origin;
    const srcs = new Set();
    for (const m of html.matchAll(/<(?:script|link)[^>]+(?:src|href)=["']([^"']+)["']/gi)) {
      const s = m[1];
      if (!s || s.startsWith('data:') || s.startsWith('#')) continue;
      try { srcs.add(new URL(s, url).href); } catch { /* ignore */ }
    }
    const jsUrls = [...srcs].filter((u) => /\.js(\?|#|$)/i.test(u)).slice(0, 15);
    const cssUrls = [...srcs].filter((u) => /\.css(\?|#|$)/i.test(u)).slice(0, 10);
    const imgUrls = [...html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]).filter((s) => s && !s.startsWith('data:')).slice(0, 50);
    receipt.markTool('fetch-bundles');
    progress(opts, 'تحلیل', 'fetch-bundles', `${jsUrls.length} باندل JS در حال دانلود…`);
    const bundlesDir = path.join(dir, 'bundles');
    fs.mkdirSync(bundlesDir, { recursive: true });
    const fetchedBundles = [];
    for (let i = 0; i < jsUrls.length; i++) {
      const got = await httpGet(jsUrls[i], 20000);
      if (!got.ok || !got.text) continue;
      const name = `bundle-${i}.js`;
      fs.writeFileSync(path.join(bundlesDir, name), got.text, 'utf8');
      fetchedBundles.push({ url: jsUrls[i], file: name, bytes: got.text.length });
    }
    steps.push({ name: 'fetch-bundles', ok: true, detail: `${fetchedBundles.length}/${jsUrls.length} JS bundles downloaded (${fetchedBundles.reduce((a, b) => a + b.bytes, 0)} bytes)` });
    const failedBundles = jsUrls.length - fetchedBundles.length;
    if (failedBundles > 0) {
      skipped.push(`${failedBundles}/${jsUrls.length} باندل JS دانلود نشد — endpointهای داخل آن‌ها در این گزارش نیست`);
    }
    // 3 — extract endpoints + assets from the real bytes.
    receipt.markTool('extract');
    const haystack = html + '\n' + fetchedBundles.map((b) => fs.readFileSync(path.join(bundlesDir, b.file), 'utf8')).join('\n');
    const endpoints = extractEndpoints(haystack).filter((e) => !e.startsWith(origin + '/') || e.includes('/api/'));
    const assets = {
      scripts: jsUrls, styles: cssUrls,
      images: imgUrls.map((s) => { try { return new URL(s, url).href; } catch { return s; } }),
    };
    fs.writeFileSync(path.join(dir, 'endpoints.json'), JSON.stringify({ url, fetchedAt: new Date().toISOString(), endpoints, assets, bundles: fetchedBundles }, null, 2), 'utf8');
    // Read-back verification: the file on disk must say exactly what
    // we claim — count the endpoints from the file, not from memory.
    const readBack = JSON.parse(fs.readFileSync(path.join(dir, 'endpoints.json'), 'utf8'));
    if (!Array.isArray(readBack.endpoints) || readBack.endpoints.length !== endpoints.length) {
      return fail('verify', 'endpoints.json روی دیسک با چیزی که استخراج شد نمی‌خواند؛ گزارش ساخته نشد.');
    }
    const report = [
      `# Web-app analysis — ${url}`,
      '',
      `- Fetched: ${page.status}, ${html.length} bytes (page.html)`,
      `- JS bundles downloaded: ${fetchedBundles.length}/${jsUrls.length}`,
      `- Endpoints found: ${endpoints.length}`,
      `- Assets: ${assets.scripts.length} scripts, ${assets.styles.length} styles, ${assets.images.length} images`,
      '',
      '## Endpoints',
      ...(endpoints.length ? endpoints.map((e) => `- ${e}`) : ['(none found in the fetched HTML/JS)']),
      '',
      '## Note',
      'Only what was actually fetched is listed above. If the app renders its API calls after login or inside lazy chunks, those endpoints are NOT here — the report says so instead of guessing them.',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(dir, 'report.md'), report, 'utf8');
    steps.push({ name: 'extract', ok: true, detail: `${endpoints.length} endpoints, ${assets.images.length} image URLs extracted (read back from endpoints.json on disk)` });
    receipt.markTool('verify');
    const rel = listFilesRecursive(dir, dir);
    const files = verifyFiles(dir, rel);
    const outPath = path.join(root, `web-${path.basename(dir)}.tar.gz`);
    const delivered = await tarGz(dir, outPath);
    receipt.finish(outPath);
    steps.push({ name: 'verify', ok: true, detail: `${files.length} files verified on disk; deliverable ${path.basename(outPath)} (${delivered.bytes} bytes)` });
    return buildResult({
      ok: true, kind: 'analyze-webapp', out: outPath, dir, files, steps, receipt, skipped,
      output: `وب‌اپ بررسی شد — صفحه با HTTP ${page.status} گرفته شد؛ ${fetchedBundles.length}/${jsUrls.length} باندل JS دانلود شد؛ ${endpoints.length} endpoint پیدا شد${endpoints.length === 0 ? ' (در HTML و باندل‌های گرفته‌شده چیزی نبود)' : ''}. فایل تحویلی: ${path.basename(outPath)} (report.md + endpoints.json + باندل‌ها).${skipped.length ? ` انجام نشد: ${skipped.join('؛ ')}.` : ''}`,
      extra: { url, endpoints: endpoints.length, actions: [
        { label: 'تحلیل دوباره', skill: 'reverse-api-engineer', args: { input: url } },
      ] },
    });
  } catch (err) {
    return fail('analyze', String(err.message || err));
  }
}

// androguard dump helper (written into the analysis dir and run
// with python3). Bounded: dex strings capped at 3000, min length 4.
const ANDROGUARD_DUMP_PY = `import io, json, re, sys
# androguard logs thousands of DEBUG/WARNING lines to stderr (loguru);
# on a real APK that exceeds the caller's 16 MB capture buffer and the
# run is killed before it finishes (proven 2026-12-02 on F-Droid.apk:
# 28 s in, killed by maxBuffer). Silence it: only ERROR reaches
# stderr, and anything logged during the analysis is discarded.
from loguru import logger
logger.remove()
logger.add(sys.stderr, level="ERROR")
from androguard.misc import AnalyzeAPK
apk_path, out_json, out_strings, out_urls = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
_err = io.StringIO()
_old = sys.stderr
sys.stderr = _err
try:
    a, d, dx = AnalyzeAPK(apk_path)
finally:
    sys.stderr = _old
info = {
  "package": a.get_package(),
  "version_name": a.get_androidversion_name(),
  "version_code": a.get_androidversion_code(),
  "app_name": a.get_app_name(),
  "main_activity": a.get_main_activity(),
  "permissions": sorted(a.get_permissions()),
  "activities": sorted(a.get_activities()),
  "services": sorted(a.get_services()),
  "receivers": sorted(a.get_receivers()),
  "providers": sorted(a.get_providers()),
  # get_dex() in androguard 4.x returns millions of entries (proven
  # 2026-12-02: 9,297,616 on F-Droid.apk — a 74 MB manifest.json);
  # the dex FILE names come from the APK file list instead.
  "dex_files": sorted(n for n in a.get_files() if n.endswith(".dex")),
}
try:
    xml = a.get_android_manifest_xml()
    from lxml import etree
    info["manifest_xml"] = etree.tostring(xml, encoding="unicode")[:20000]
except Exception as e:
    info["manifest_xml"] = None
    info["manifest_error"] = str(e)[:200]
with open(out_json, "w") as f:
    json.dump(info, f, indent=2, ensure_ascii=False)
strings = set()
try:
    raw = a.get_file("classes.dex") or b""
    for m in re.finditer(rb"[ -~]{4,}", raw[:2 * 1024 * 1024]):
        s = m.group(0).decode("ascii", "ignore")
        strings.add(s)
        if len(strings) >= 3000:
            break
except Exception:
    pass
with open(out_strings, "w") as f:
    f.write("\\n".join(sorted(strings)))
# URLs: scan EVERY dex file fully for http(s) URLs. Filtering the
# strings list misses them — F-Droid has no http URL in the first
# 2 MB of classes.dex (proven 2026-12-02: 0 URLs from 2999 strings),
# but its dex files do contain URLs.
urls = set()
for _name in info["dex_files"]:
    try:
        _raw = a.get_file(_name) or b""
        for _m in re.finditer(rb"https?://[^\\x00-\\x20\\x22\\x27<>\\\\]{4,200}", _raw):
            urls.add(_m.group(0).decode("ascii", "ignore"))
            if len(urls) >= 200:
                break
    except Exception:
        pass
    if len(urls) >= 200:
        break
with open(out_urls, "w") as f:
    f.write("\\n".join(sorted(urls)) + ("\\n" if urls else ""))
print(json.dumps({"package": info["package"], "strings": len(strings), "urls": len(urls)}))
`;

async function analyzeApk(opts = {}) {
  const receipt = createReceipt('analyze-apk');
  const steps = [];
  // ranOk: what REALLY ran, with verified counts. skipped: what did
  // NOT run, with the plain reason. The success message is built
  // ONLY from ranOk; if ranOk is empty the result is a failure —
  // an extraction that never ran is never reported as done.
  const ranOk = [];
  const skipped = [];
  const file = path.resolve(String(opts.file || '').trim());
  const root = opts.outDir || path.join(BUILD_ROOT_DEFAULT, 'analysis');
  const dir = path.join(root, `apk-${Date.now()}`);
  const fail = (step, error, extra) => buildResult({ ok: false, kind: 'analyze-apk', dir, steps, receipt, error, step, skipped, ...(extra || {}) });
  progress(opts, 'تحلیل', 'start', `APK ${path.basename(file)} — تحلیل شروع شد`);
  try {
    if (!file) return fail('input', 'فایل APK را بده.');
    let st;
    try { st = fs.statSync(file); } catch { return fail('input', `فایل «${file}» پیدا نشد.`); }
    if (!st.isFile() || !/\.apk$/i.test(file)) return fail('input', `«${file}» یک فایل APK نیست.`);
    fs.mkdirSync(dir, { recursive: true });
    const reportLines = [`# APK analysis — ${path.basename(file)}`, '', `- Size: ${st.size} bytes`, ''];
    // 1 — androguard (manifest, permissions, strings).
    receipt.markTool('androguard-check');
    const ag = await run('python3', ['-c', 'import androguard; print("ok")'], { timeoutMs: 30000 });
    if (ag.code !== 0) {
      skipped.push('androguard: نصب نیست — manifest و permissionها و رشته‌ها استخراج نشدند (نصب: bash scripts/install-build-tools.sh، بخش APK)');
      reportLines.push('## androguard — NOT INSTALLED', '', 'androguard نصب نیست؛ manifest و رشته‌ها استخراج نشدند. نصب: `bash scripts/install-build-tools.sh` (بخش APK).', '');
      steps.push({ name: 'androguard', ok: false, detail: 'androguard not installed — manifest/strings skipped honestly' });
    } else {
      const helper = path.join(dir, '.androguard-dump.py');
      fs.writeFileSync(helper, ANDROGUARD_DUMP_PY, 'utf8');
      progress(opts, 'تحلیل', 'androguard', 'androguard: خواندن manifest و رشته‌ها…');
      const dump = await run('python3', [helper, file, path.join(dir, 'manifest.json'), path.join(dir, 'strings.txt'), path.join(dir, 'urls.txt')], { timeoutMs: 300000 });
      if (dump.code !== 0) {
        skipped.push(`androguard: اجرا نشد — ${(dump.stderr || dump.stdout).trim().slice(0, 150)}`);
        reportLines.push('## androguard — FAILED', '', `androguard اجرا نشد: ${(dump.stderr || dump.stdout).trim().slice(0, 300)}`, '');
        steps.push({ name: 'androguard', ok: false, detail: `androguard run failed: ${(dump.stderr || dump.stdout).trim().slice(0, 200)}` });
      } else {
        const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
        const urlsPath = path.join(dir, 'urls.txt');
        let urls = fs.readFileSync(urlsPath, 'utf8').split('\n').filter(Boolean);
        if (urls.length === 0) {
          // An empty finding is a finding, not a failure — but an
          // empty file fails the verify step, so say so in the file.
          fs.writeFileSync(urlsPath, '# no http(s) URLs found in the dex files\n', 'utf8');
        }
        ranOk.push(`androguard: package ${manifest.package}، ${manifest.permissions.length} permission، ${urls.length} URL`);
        reportLines.push('## Manifest (androguard)', '', `- Package: ${manifest.package}`, `- Version: ${manifest.version_name} (${manifest.version_code})`, `- App: ${manifest.app_name || '(unknown)'}`, `- Main activity: ${manifest.main_activity || '(unknown)'}`, `- Permissions: ${manifest.permissions.length}`, `- Activities: ${manifest.activities.length}, services: ${manifest.services.length}, receivers: ${manifest.receivers.length}`, `- URLs found in strings: ${urls.length} (urls.txt)`, '');
        steps.push({ name: 'androguard', ok: true, detail: `package ${manifest.package}, ${manifest.permissions.length} permissions, ${urls.length} URLs` });
      }
    }
    // 2 — apktool decode (needs java + apktool).
    receipt.markTool('apktool-check');
    const hasJava = await commandExists('java');
    const apktoolBin = await commandExists('apktool') ? commandPath('apktool') : null;
    if (!hasJava || !apktoolBin) {
      skipped.push(`apktool: در دسترس نیست (${!hasJava ? 'java نیست' : ''}${!hasJava && !apktoolBin ? '، ' : ''}${!apktoolBin ? 'apktool نیست' : ''}) — decode منابع انجام نشد (نصب: bash scripts/install-build-tools.sh، بخش APK)`);
      reportLines.push('## apktool — NOT AVAILABLE', '', `decode کامل منابع انجام نشد (${!hasJava ? 'java نیست' : ''}${!hasJava && !apktoolBin ? '، ' : ''}${!apktoolBin ? 'apktool نیست' : ''}). نصب: \`bash scripts/install-build-tools.sh\` (بخش APK — JRE + apktool).`, '');
      steps.push({ name: 'apktool', ok: false, detail: `skipped honestly (java: ${hasJava}, apktool: ${!!apktoolBin})` });
    } else {
      const decoded = path.join(dir, 'decoded');
      const guard = diskGuard(300, 'apktool decode', dir);
      if (!guard.ok) {
        skipped.push(`apktool: ${guard.error}`);
        steps.push({ name: 'apktool', ok: false, detail: guard.error });
      } else {
        progress(opts, 'تحلیل', 'apktool', 'apktool: decode منابع…');
        const dec = await run(apktoolBin, ['d', '-f', '-o', decoded, file], { timeoutMs: 600000 });
        if (dec.code !== 0) {
          skipped.push(`apktool: decode نشد — ${(dec.stderr || dec.stdout).trim().slice(0, 150)}`);
          reportLines.push('## apktool — FAILED', '', `apktool decode نشد: ${(dec.stderr || dec.stdout).trim().slice(0, 300)}`, '');
          steps.push({ name: 'apktool', ok: false, detail: `apktool failed: ${(dec.stderr || dec.stdout).trim().slice(0, 200)}` });
        } else {
          const hasManifest = fs.existsSync(path.join(decoded, 'AndroidManifest.xml'));
          ranOk.push(`apktool: منابع decode شد (AndroidManifest.xml: ${hasManifest ? 'بله' : 'خیر'})`);
          reportLines.push('## apktool decode', '', `- Decoded to decoded/ (AndroidManifest.xml: ${hasManifest ? 'yes' : 'no'})`, '');
          steps.push({ name: 'apktool', ok: true, detail: `decoded to ${decoded}` });
        }
      }
    }
    // 3 — jadx decompile (needs jadx; heavy, best-effort).
    receipt.markTool('jadx-check');
    const jadxBin = (await commandExists('jadx')) ? commandPath('jadx') : (fs.existsSync(path.join(TOOLS_DIR, 'jadx', 'bin', 'jadx')) ? path.join(TOOLS_DIR, 'jadx', 'bin', 'jadx') : null);
    if (!jadxBin) {
      skipped.push('jadx: نصب نیست — سورس جاوا دیکامپایل نشد (نصب: bash scripts/install-build-tools.sh، بخش APK)');
      reportLines.push('## jadx — NOT INSTALLED', '', 'jadx نصب نیست؛ سورس جاوا دیکامپایل نشد. نصب: `bash scripts/install-build-tools.sh` (بخش APK). androguard/apktool بالا همان اطلاعاتی است که بدون jadx می‌شود گرفت.', '');
      steps.push({ name: 'jadx', ok: false, detail: 'jadx not installed — Java decompile skipped honestly' });
    } else {
      const srcDir = path.join(dir, 'java-src');
      const guard = diskGuard(500, 'jadx decompile', dir);
      if (!guard.ok) {
        skipped.push(`jadx: ${guard.error}`);
        steps.push({ name: 'jadx', ok: false, detail: guard.error });
      } else {
        progress(opts, 'تحلیل', 'jadx', 'jadx: دیکامپایل سورس جاوا…');
        const dx = await run(jadxBin, ['-d', srcDir, '--no-res', file], { timeoutMs: 900000 });
        let javaCount = 0;
        try {
          const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.java$/.test(e.name)) javaCount++; } };
          if (fs.existsSync(srcDir)) walk(srcDir);
        } catch { /* ignore */ }
        if (dx.code !== 0 && javaCount === 0) {
          skipped.push(`jadx: اجرا نشد — ${(dx.stderr || dx.stdout).trim().slice(0, 150)}`);
          reportLines.push('## jadx — FAILED', '', `jadx اجرا نشد: ${(dx.stderr || dx.stdout).trim().slice(0, 300)}`, '');
          steps.push({ name: 'jadx', ok: false, detail: `jadx failed: ${(dx.stderr || dx.stdout).trim().slice(0, 200)}` });
        } else {
          ranOk.push(`jadx: ${javaCount} فایل جاوا دیکامپایل شد`);
          reportLines.push('## jadx decompile', '', `- Java sources: ${javaCount} files in java-src/`, '');
          steps.push({ name: 'jadx', ok: true, detail: `${javaCount} Java files decompiled` });
        }
      }
    }
    reportLines.push('## Note', '', 'Only what actually ran is listed above. A tool that is not installed is reported as missing — nothing was faked from it.', '');
    const reportPath = path.join(dir, 'report.md');
    fs.writeFileSync(reportPath, reportLines.join('\n'), 'utf8');
    // HONESTY GATE: if NO extraction ran, this is a failure, not a
    // report to deliver as "done". The report file still exists (it
    // documents exactly what was missing) and its path is returned
    // for debugging — but out stays null, so nothing is sent as if
    // the extraction had happened.
    if (ranOk.length === 0) {
      verifyFile(reportPath);
      return fail('analyze', `هیچ استخرای از APK انجام نشد: ${skipped.join('؛ ')}.`, { extra: { report: reportPath } });
    }
    receipt.markTool('verify');
    // decoded/ is big — verify its manifest only; java-src/ is
    // counted, not read file-by-file (the count is in the jadx step).
    const rel = listFilesRecursive(dir, dir)
      .filter((f) => (!f.startsWith('decoded/') || f === 'decoded/AndroidManifest.xml') && !f.startsWith('java-src/'));
    const files = verifyFiles(dir, rel);
    const tarGuard = diskGuard(500, 'apk deliverable tar', dir);
    if (!tarGuard.ok) return fail('disk-guard', tarGuard.error);
    const outPath = path.join(root, `apk-${path.basename(dir)}.tar.gz`);
    const delivered = await tarGz(dir, outPath);
    receipt.finish(outPath);
    steps.push({ name: 'verify', ok: true, detail: `${files.length} files verified on disk; deliverable ${path.basename(outPath)} (${delivered.bytes} bytes)` });
    return buildResult({
      ok: true, kind: 'analyze-apk', out: outPath, dir, files, steps, receipt, skipped,
      output: `APK بررسی شد — ${ranOk.join('؛ ')}.${skipped.length ? ` انجام نشد: ${skipped.join('؛ ')}.` : ''} فایل تحویلی: ${path.basename(outPath)} (report.md + فایل‌های استخراج‌شده).`,
      extra: { apk: path.basename(file), extracted: ranOk, actions: [
        { label: 'تحلیل دوباره', skill: 'reverse-api-engineer', args: { input: file } },
      ] },
    });
  } catch (err) {
    return fail('analyze', String(err.message || err));
  }
}

// One entry: an .apk file or a web-app URL -> extraction.
async function extractFromApp(opts = {}) {
  const input = String(opts.input || opts.file || opts.url || '').trim();
  if (!input) return buildResult({ ok: false, kind: 'analyze', error: 'فایل APK یا آدرس وب‌اپ را بده.', step: 'input' });
  if (/\.apk$/i.test(input)) return analyzeApk({ file: input, outDir: opts.outDir, what: opts.what });
  if (/^https?:\/\//.test(input)) return analyzeWebApp({ url: input, outDir: opts.outDir, what: opts.what });
  return buildResult({ ok: false, kind: 'analyze', error: 'ورودی باید فایل APK یا آدرس وب‌اپ (http(s)://...) باشد.', step: 'input' });
}

// ---------------------------------------------------------------------------
// Orchestrator + platform status
// ---------------------------------------------------------------------------

async function build(request = {}) {
  const type = String(request.type || request.kind || '').toLowerCase();
  switch (type) {
    case 'bot': return buildBot(request);
    case 'site': return buildSite(request);
    case 'app': return buildApp(request);
    case 'db': return buildDb(request);
    case 'patch': return patchFile(request);
    case 'deploy-git': return deployGit(request);
    case 'deploy-pages': return deployPages(request);
    case 'analyze': return extractFromApp(request);
    case 'status': return buildPlatformsStatus();
    default:
      return buildResult({ ok: false, kind: 'build', error: `نوع ساخت «${type || '(خالی)'}» پشتیبانی نمی‌شود. نوع‌ها: bot، site، app، db، patch، deploy-git، deploy-pages، analyze، status.`, step: 'type' });
  }
}

async function modulePresent(name) {
  for (const base of [path.join(__dirname, 'node_modules'), path.join(TOOLS_DIR, 'node_modules')]) {
    try { if (fs.existsSync(path.join(base, name))) return true; } catch { /* ignore */ }
  }
  return false;
}

async function pyModulePresent(mod) {
  const r = await run('python3', ['-c', `import ${mod}`], { timeoutMs: 30000 });
  return r.code === 0;
}

async function buildPlatformsStatus() {
  const receipt = createReceipt('build-status');
  receipt.markTool('status-check');
  const node = await modulePresent('telegraf');
  const vite = await modulePresent('vite');
  const ntba = await modulePresent('node-telegram-bot-api');
  const sqlite = await modulePresent('better-sqlite3');
  const wrangler = await modulePresent('wrangler');
  const ptb = await pyModulePresent('telegram');
  const ag = await pyModulePresent('androguard');
  const java = await commandExists('java');
  const apktool = await commandExists('apktool');
  const jadx = await commandExists('jadx');
  const git = await commandExists('git');
  const free = diskFreeGB();
  const platforms = {
    bots: {
      telegraf: node, 'node-telegram-bot-api': ntba, 'python-telegram-bot': ptb,
      zerodep: true,
      note: 'Telegraf / node-telegram-bot-api / python-telegram-bot / zero-dep — قالب واقعی + node --check/py_compile + smoke run با توکن جعلی.',
    },
    sites: {
      single: true, vite, note: 'تک‌فایل HTML (بدون وابستگی) + Vite (npm install + vite build واقعی).',
    },
    apps: {
      node: sqlite, python: true, sqlite: true,
      note: 'اپ Node با better-sqlite3 + اپ Python با sqlite3 stdlib؛ هر دو با تست دود واقعی (سرور بالا می‌آید، یادداشت ساخته و خوانده می‌شود).',
    },
    deploy: {
      git, wrangler, token: !!(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID),
      note: 'git push و wrangler pages deploy فقط با confirm تو اجرا می‌شوند؛ توکن Cloudflare را خودت می‌دهی و هرگز ذخیره نمی‌شود.',
    },
    analysis: {
      'web-app': true, androguard: ag, apktool, jadx, java,
      note: 'وب‌اپ: fetch + باندل‌ها + endpoint. APK: androguard (manifest/رشته‌ها) + apktool + jadx — هر ابزاری که نصب نباشد صادقانه گزارش می‌شود.',
    },
    disk: { freeGB: free === null ? null : +free.toFixed(1), guardGB: DISK_GUARD_FREE_GB },
  };
  const lines = [
    'وضعیت BUILD-PLATFORMS:',
    `- ربات: telegraf=${node ? 'نصب است' : 'نصب نیست'}، node-telegram-bot-api=${ntba ? 'نصب است' : 'نصب نیست'}، python-telegram-bot=${ptb ? 'نصب است' : 'نصب نیست'}، zero-dep=همیشه`,
    `- سایت: تک‌فایل=همیشه، vite=${vite ? 'نصب است' : 'نصب نیست'}`,
    `- اپ: node+sqlite=${sqlite ? 'نصب است' : 'نصب نیست'}، python+sqlite=همیشه`,
    `- دیپلوی: git=${git ? 'هست' : 'نیست'}، wrangler=${wrangler ? 'نصب است' : 'نصب نیست'}، توکن Cloudflare=${platforms.deploy.token ? 'هست' : 'نیست (خودت می‌دهی)'}`,
    `- تحلیل APK: androguard=${ag ? 'نصب است' : 'نصب نیست'}، apktool=${apktool ? 'هست' : 'نیست'}، jadx=${jadx ? 'هست' : 'نیست'}`,
    `- دیسک آزاد: ${free === null ? 'خوانده نشد' : free.toFixed(1) + ' GB'} (حد نگهبان: ${DISK_GUARD_FREE_GB} GB)`,
  ];
  return buildResult({ ok: true, kind: 'status', output: lines.join('\n'), receipt, extra: { platforms } });
}

module.exports = {
  build, buildBot, buildSite, buildApp, buildDb, patchFile,
  deployGit, deployPages, analyzeWebApp, analyzeApk, extractFromApp,
  buildPlatformsStatus, diskGuard, diskFreeGB, DISK_GUARD_FREE_GB,
  BOT_PLATFORMS, deployPagesScript, deployGitScript,
};
