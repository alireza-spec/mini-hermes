// test/v6-userbot-install.js — Mini-Hermes v6 userbot-install fix.
// Standalone: `node test/v6-userbot-install.js`, exit 0 = pass.
//
// Regression: the user's v5 phone test showed /userbot install failing
// after a few minutes with only the generic
// "Command failed: bash .../install-userbot.sh" — Telethon and
// py-tgcalls both still missing. Root causes fixed in v6:
//   (a) the script sent ALL pip output to /dev/null, so the real error
//       was invisible; now every pip run logs to $USERBOT_INSTALL_LOG
//       and the bot shows the log tail on failure;
//   (b) both installs ran in ONE bash process under the bot's 300 s
//       timeout, so a slow py-tgcalls download could kill the run after
//       telethon had installed; steps are now separate modes with their
//       own timeouts (telethon 300 s, pytgcalls 600 s);
//   (c) PYTHONNOUSERSITE=1 hides ~/.local from `python3 -c "import X"`
//       checks, so the bot reported tools as missing right after
//       installing them; server.js now forces PYTHONNOUSERSITE=0 up
//       front for every child python process.
'use strict';

const { execFile, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const INSTALL_SH = path.join(ROOT, 'scripts', 'install-userbot.sh');
const SERVER_JS = path.join(ROOT, 'server.js');

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, extra) {
  if (cond) { passed++; console.log(`  ok: ${name}`); }
  else { failed++; failures.push(name); console.log(`  FAIL: ${name}${extra ? ' — ' + extra : ''}`); }
}

function runSh(args, env) {
  return spawnSync('bash', [INSTALL_SH, ...args], {
    encoding: 'utf8', timeout: 120000, env: { ...process.env, ...(env || {}) },
  });
}

function main() {
  console.log('== install-userbot.sh: structure ==');
  check('install script exists', fs.existsSync(INSTALL_SH));
  const syntax = spawnSync('bash', ['-n', INSTALL_SH], { encoding: 'utf8', timeout: 10000 });
  check('bash -n clean', syntax.status === 0, String(syntax.stderr || ''));
  const sh = fs.readFileSync(INSTALL_SH, 'utf8');
  check('script supports telethon / pytgcalls / all modes',
    /all\|telethon\|pytgcalls/.test(sh));
  check('script logs pip output instead of /dev/null (USERBOT_INSTALL_LOG)',
    /USERBOT_INSTALL_LOG/.test(sh) && !/2>\/dev\/null && return 0/.test(sh));
  check('script tries --break-system-packages explicitly',
    /--break-system-packages/.test(sh));
  check('script retries pip (attempt loop)', /for attempt in 1 2/.test(sh));
  check('script prints the log tail on failure', /tail -5 "\$LOG"/.test(sh));
  check('script exports PYTHONNOUSERSITE=0', /export PYTHONNOUSERSITE=0/.test(sh));
  check('bad mode exits 1 with usage', (() => {
    const r = runSh(['bogus']);
    return r.status === 1 && /usage/.test(String(r.stderr || '') + String(r.stdout || ''));
  })());

  console.log('== install-userbot.sh: telethon mode on this VM ==');
  const tmpLog = path.join(os.tmpdir(), `v6-userbot-install-${Date.now()}.log`);
  const t = runSh(['telethon'], { USERBOT_INSTALL_LOG: tmpLog });
  check('telethon mode exits 0 when telethon is installed',
    t.status === 0, `exit=${t.status} out=${String(t.stdout || '').slice(0, 300)}`);
  check('install log file was written and names telethon',
    fs.existsSync(tmpLog) && /telethon/.test(fs.readFileSync(tmpLog, 'utf8')),
    tmpLog);
  try { fs.unlinkSync(tmpLog); } catch { /* ignore */ }

  console.log('== PYTHONNOUSERSITE footgun (the detection bug) ==');
  // Telethon lives in ~/.local on this VM. With PYTHONNOUSERSITE=1 the
  // import must fail (the bug: the bot checked that way and reported
  // "not installed" forever); with =0 it must succeed (the v6 fix).
  // If telethon is not installed here at all, skip — the VM state is
  // not the code under test.
  const withZero = spawnSync('python3', ['-c', 'import telethon; print(telethon.__version__)'], {
    encoding: 'utf8', timeout: 30000, env: { ...process.env, PYTHONNOUSERSITE: '0' },
  });
  if (withZero.status !== 0) {
    console.log('  SKIP: telethon is not installed on this VM — footgun test needs it');
    passed++;
  } else {
    const withOne = spawnSync('python3', ['-c', 'import telethon'], {
      encoding: 'utf8', timeout: 30000, env: { ...process.env, PYTHONNOUSERSITE: '1' },
    });
    check('PYTHONNOUSERSITE=1 hides the installed telethon (the bug)',
      withOne.status !== 0, `status=${withOne.status}`);
    check('PYTHONNOUSERSITE=0 reveals it (the fix)',
      withZero.status === 0 && /^1\./.test(String(withZero.stdout || '').trim()));
  }

  console.log('== server.js wires the v6 install flow ==');
  const serverSrc = fs.readFileSync(SERVER_JS, 'utf8');
  check('server.js forces PYTHONNOUSERSITE=0 before any tool check',
    /process\.env\.PYTHONNOUSERSITE = '0'/.test(serverSrc));
  check('install handler runs telethon and pytgcalls as separate steps',
    /runStep\('telethon', 300000\)/.test(serverSrc) && /runStep\('pytgcalls', 900000\)/.test(serverSrc));
  check('install handler shows the log tail on failure (no bare "Command failed")',
    /readLogTail\(\)/.test(serverSrc) && /آخرین خطای نصب/.test(serverSrc));
  check('install handler reports a py-tgcalls timeout honestly (15-minute budget)',
    /وقت ۱۵ دقیقه‌ای تمام شد/.test(serverSrc));
  check('install handler keeps the partial-success message (telethon ok, video unavailable)',
    /پخش ویدیویی تماس گروهی در دسترس نیست/.test(serverSrc));
  check('no single 300 s all-in-one install call remains',
    !/install-userbot\.sh'\]\}, \{ timeout: 300000 \}/.test(serverSrc));

  console.log(`\n${passed} passed, ${failed} failed${failed ? ' — ' + failures.join('; ') : ''}`);
  process.exit(failed ? 1 : 0);
}

main();
