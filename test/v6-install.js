// test/v6-install.js — v6 installs-that-actually-work tests
// (standalone, OFFLINE). Run: node test/v6-install.js
// (exit 0 = all pass).
//
// (a) Userbot install script, success path: the REAL
// scripts/install-userbot.sh runs against a stubbed python3/pip
// (fake bin dir on PATH) and a temp vendor dir with placeholder
// wheel filenames. Asserts the script exits 0, reports Telethon
// verified, and installed from the vendor route (--no-index).
// A failure case (stub pip exits 1) asserts the script exits
// non-zero and prints the pip error LOUDLY (the v6 fix — the old
// script silenced it with 2>/dev/null).
// (b) In-chat install regression: installTool() with a mocked
// executor — a missing tool ends verified present (install ran +
// verify ran + honest result); already-installed skips install;
// install failure is reported honestly; unknown/malicious names
// never reach the executor.
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const { parseInstallRequest, installTool, installResultText, listInstallable } = require('../install');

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

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { ...opts, timeout: 60000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

// Fake python3: state lives in $FAKE_PY_STATE. `-m pip install`
// touches the installed markers (or fails loudly when
// $FAKE_PIP_FAIL is set); `-c "import telethon"` succeeds only
// after the marker exists — so the script's verify step is real
// logic, not a stubbed constant.
const FAKE_PYTHON3 = `#!/bin/bash
STATE="\${FAKE_PY_STATE:-/tmp/fake-py-state}"
mkdir -p "$STATE"
if [ "$1" = "-m" ] && [ "$2" = "pip" ] && [ "$3" = "--version" ]; then echo "pip 24.0 from fake"; exit 0; fi
if [ "$1" = "-m" ] && [ "$2" = "pip" ]; then
  echo "fake-pip args: $*" >> "$STATE/pip-calls.log"
  if [ -n "$FAKE_PIP_FAIL" ]; then echo "fake-pip: ERROR: Could not find a version that satisfies the requirement telethon (mocked network failure)" >&2; exit 1; fi
  touch "$STATE/installed-telethon" "$STATE/installed-pytgcalls"
  echo "fake-pip: installed telethon + py-tgcalls from local wheels"
  exit 0
fi
if [ "$1" = "-c" ]; then
  case "$2" in
    *import\\ telethon*)
      if [ -f "$STATE/installed-telethon" ]; then echo "telethon: 1.45.0"; exit 0; else echo "ModuleNotFoundError: No module named 'telethon'" >&2; exit 1; fi ;;
    *import\\ pytgcalls*)
      if [ -f "$STATE/installed-pytgcalls" ]; then echo "pytgcalls: 2.3.3"; exit 0; else echo "ModuleNotFoundError: No module named 'pytgcalls'" >&2; exit 1; fi ;;
    *) echo "fake-python: unknown -c: $2" >&2; exit 1 ;;
  esac
fi
if [ "$1" = "--version" ]; then echo "Python 3.12.3 (fake)"; exit 0; fi
echo "fake-python: unhandled args: $*" >&2; exit 1
`;

const FAKE_FFMPEG = '#!/bin/bash\necho /usr/bin/ffmpeg (fake)\n';

function makeFakeEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v6-install-'));
  const bin = path.join(dir, 'bin');
  const vendor = path.join(dir, 'vendor');
  const state = path.join(dir, 'state');
  fs.mkdirSync(bin);
  fs.mkdirSync(vendor);
  fs.mkdirSync(state);
  fs.writeFileSync(path.join(bin, 'python3'), FAKE_PYTHON3, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'ffmpeg'), FAKE_FFMPEG, { mode: 0o755 });
  for (const w of ['telethon-1.45.0-py3-none-any.whl', 'py_tgcalls-2.3.3-py3-none-any.whl',
    'ntgcalls-2.2.5-cp312-cp312-manylinux_2_28_x86_64.whl', 'rsa-4.9.1-py3-none-any.whl',
    'pyaes-1.6.1-py3-none-any.whl']) {
    fs.writeFileSync(path.join(vendor, w), '');
  }
  return {
    dir, bin, vendor, state,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      INSTALL_USERBOT_VENDOR_DIR: vendor,
      FAKE_PY_STATE: state,
    },
  };
}

(async () => {
  // ---- (a) install-userbot.sh against stubbed pip ----
  await check('userbot script: --dry-run reports a complete vendor plan', async () => {
    const f = makeFakeEnv();
    const r = await run('bash', [path.join(ROOT, 'scripts', 'install-userbot.sh'), '--dry-run'], { env: f.env });
    assert.strictEqual(r.code, 0, `dry-run exit ${r.code}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /plan is complete/);
    assert.match(r.stdout, /--no-index/);
  });

  await check('userbot script: success path installs from vendor + verifies Telethon', async () => {
    const f = makeFakeEnv();
    const r = await run('bash', [path.join(ROOT, 'scripts', 'install-userbot.sh')], { env: f.env });
    const out = r.stdout + r.stderr;
    assert.strictEqual(r.code, 0, `exit ${r.code}: ${out}`);
    assert.match(out, /telethon: installed/);
    assert.match(out, /telethon: 1\.45\.0/);
    assert.match(out, /pytgcalls: 2\.3\.3/);
    const calls = fs.readFileSync(path.join(f.state, 'pip-calls.log'), 'utf8');
    assert.match(calls, /--no-index/, 'pip must run with --no-index (vendor route)');
    assert.match(calls, /--find-links/);
  });

  await check('userbot script: pip failure is LOUD and exits non-zero', async () => {
    const f = makeFakeEnv();
    const r = await run('bash', [path.join(ROOT, 'scripts', 'install-userbot.sh')], {
      env: { ...f.env, FAKE_PIP_FAIL: '1' },
    });
    const out = r.stdout + r.stderr;
    assert.notStrictEqual(r.code, 0, `expected non-zero exit, got output: ${out}`);
    assert.match(out, /INSTALL FAILED/);
    assert.match(out, /mocked network failure/, 'the exact pip error must be printed, not swallowed');
    assert.match(out, /telethon: MISSING/);
  });

  await check('userbot script: second run is idempotent (already installed)', async () => {
    const f = makeFakeEnv();
    const r1 = await run('bash', [path.join(ROOT, 'scripts', 'install-userbot.sh')], { env: f.env });
    assert.strictEqual(r1.code, 0);
    const callsBefore = fs.readFileSync(path.join(f.state, 'pip-calls.log'), 'utf8');
    const r2 = await run('bash', [path.join(ROOT, 'scripts', 'install-userbot.sh')], { env: f.env });
    assert.strictEqual(r2.code, 0);
    assert.match(r2.stdout, /telethon: already installed/);
    const callsAfter = fs.readFileSync(path.join(f.state, 'pip-calls.log'), 'utf8');
    assert.strictEqual(callsAfter, callsBefore, 'second run must not reinstall');
  });

  // ---- (b) in-chat install (install.js, mocked executor) ----
  function mockExecFactory(state, opts = {}) {
    const calls = [];
    const exec = async (cmd, args) => {
      const joined = [cmd, ...args].join(' ');
      calls.push(joined);
      if (joined.includes('import telethon')) {
        return state.telethon ? { code: 0, stdout: 'telethon: 1.45.0', stderr: '' }
          : { code: 1, stdout: '', stderr: "ModuleNotFoundError: No module named 'telethon'" };
      }
      if (joined.includes('import pytgcalls')) {
        return state.pytgcalls ? { code: 0, stdout: 'pytgcalls: 2.3.3', stderr: '' }
          : { code: 1, stdout: '', stderr: "ModuleNotFoundError: No module named 'pytgcalls'" };
      }
      if (joined.includes('import pptx')) {
        return state.pptx ? { code: 0, stdout: 'pptx ok', stderr: '' }
          : { code: 1, stdout: '', stderr: "ModuleNotFoundError: No module named 'pptx'" };
      }
      if (joined.includes('command -v yt-dlp')) {
        return state.ytdlp ? { code: 0, stdout: '/usr/bin/yt-dlp', stderr: '' }
          : { code: 1, stdout: '', stderr: '' };
      }
      if (joined.includes('pip') && joined.includes('telethon')) {
        if (opts.failInstall) return { code: 1, stdout: '', stderr: 'ERROR: mocked pip failure: index unreachable' };
        state.telethon = true;
        return { code: 0, stdout: 'Successfully installed telethon-1.45.0', stderr: '' };
      }
      if (joined.includes('pip') && joined.includes('py-tgcalls')) {
        state.pytgcalls = true;
        return { code: 0, stdout: 'Successfully installed py-tgcalls-2.3.3', stderr: '' };
      }
      if (joined.includes('pip') && joined.includes('python-pptx')) {
        state.pptx = true;
        return { code: 0, stdout: 'Successfully installed python-pptx-1.0.2', stderr: '' };
      }
      if (joined.includes('apt-get') && joined.includes('yt-dlp')) {
        state.ytdlp = true;
        return { code: 0, stdout: 'yt-dlp installed', stderr: '' };
      }
      return { code: 1, stdout: '', stderr: `mock: unhandled: ${joined}` };
    };
    exec.calls = calls;
    return exec;
  }

  await check('parseInstallRequest: Persian/English install requests route, statements do not', () => {
    assert.strictEqual(parseInstallRequest('تلتون نصب کن'), 'telethon');
    assert.strictEqual(parseInstallRequest('yt-dlp رو نصب کن'), 'yt-dlp');
    assert.strictEqual(parseInstallRequest('لطفا python-pptx نصب کن'), 'python-pptx');
    assert.strictEqual(parseInstallRequest('پی‌تی‌جی‌کالز رو نصب کن'), 'pytgcalls');
    assert.strictEqual(parseInstallRequest('یوزربات رو نصب کن'), 'userbot');
    assert.strictEqual(parseInstallRequest('please install telethon'), 'telethon');
    assert.strictEqual(parseInstallRequest('تلتون نصب نیست'), null);
    assert.strictEqual(parseInstallRequest('هوا چطوره'), null);
    assert.strictEqual(parseInstallRequest(''), null);
  });

  await check('in-chat install: missing tool ends verified present (install + verify ran)', async () => {
    const state = { telethon: false };
    const exec = mockExecFactory(state);
    const r = await installTool('تلتون نصب کن', { exec });
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.tool, 'telethon');
    assert.strictEqual(r.installed, true);
    assert.strictEqual(r.verified, true);
    assert.strictEqual(state.telethon, true);
    const pipCalls = exec.calls.filter((c) => c.includes('pip'));
    assert.strictEqual(pipCalls.length, 1, `expected 1 pip call, got: ${pipCalls.join(' | ')}`);
    assert.match(pipCalls[0], /--no-index/, 'vendor route must be used');
    assert.match(pipCalls[0], /telethon==1\.45\.0/);
    const verifyCalls = exec.calls.filter((c) => c.includes('import telethon'));
    assert.strictEqual(verifyCalls.length, 2, 'verify must run before AND after install');
    assert.match(installResultText(r), /نصب شد/);
  });

  await check('in-chat install: already-installed tool skips install', async () => {
    const state = { telethon: true };
    const exec = mockExecFactory(state);
    const r = await installTool('telethon', { exec });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.alreadyInstalled, true);
    assert.strictEqual(exec.calls.filter((c) => c.includes('pip')).length, 0, 'no pip call when already installed');
  });

  await check('in-chat install: install failure is reported honestly with the error', async () => {
    const state = { telethon: false };
    const exec = mockExecFactory(state, { failInstall: true });
    const r = await installTool('telethon', { exec });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.verified, false);
    assert.match(r.detailFa, /نصب نشد/);
    assert.match(r.error, /mocked pip failure/);
    assert.match(installResultText(r), /نصب نشد/);
  });

  await check('in-chat install: unknown tool refuses with the installable list', async () => {
    const state = {};
    const exec = mockExecFactory(state);
    const r = await installTool('فلان‌ابزار عجیب', { exec });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.tool, null);
    assert.match(r.detailFa, /نمی‌شناسم/);
    assert.strictEqual(exec.calls.length, 0, 'executor must never run for an unknown tool');
    assert.ok(listInstallable().includes('Telethon'));
  });

  await check('in-chat install: injected text can only select a route, never reach argv', async () => {
    const state = {};
    const exec = mockExecFactory(state);
    const r = await installTool('telethon; rm -rf /', { exec });
    // The injection is inert by construction: user text only SELECTS
    // the route; every argv is fixed. So telethon installs, and no
    // executor call may contain the injected text.
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.ok(exec.calls.length > 0);
    assert.ok(!exec.calls.some((c) => c.includes('rm -rf')), `injection leaked into argv: ${exec.calls.join(' | ')}`);
    assert.ok(exec.calls.every((c) => !c.includes(';')), `shell metachar reached argv: ${exec.calls.join(' | ')}`);
  });

  await check('in-chat install: demucs is honestly uninstallable (no fake attempt)', async () => {
    const state = {};
    const exec = mockExecFactory(state);
    const r = await installTool('دموکس نصب کن', { exec });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.tool, 'demucs');
    assert.match(r.detailFa, /نمی‌توانم نصب کنم/);
    assert.strictEqual(exec.calls.length, 0, 'no install attempt for a tool with no viable route');
  });

  await check('in-chat install: apt route installs + verifies a CLI tool', async () => {
    const state = { ytdlp: false };
    const exec = mockExecFactory(state);
    const r = await installTool('yt-dlp رو نصب کن', { exec });
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.verified, true);
    assert.ok(exec.calls.some((c) => c.includes('apt-get') && c.includes('yt-dlp')));
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
