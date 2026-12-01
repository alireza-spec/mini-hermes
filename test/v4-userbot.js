// test/v4-userbot.js — Mini-Hermes v4 userbot login + stream-request layer.
// Standalone: `node test/v4-userbot.js`, exit 0 = pass.
// OFFLINE ONLY: no real Telegram calls, no network, no real login.
// The login CLI is exercised through a temp session dir
// (USERBOT_SESSION_DIR) so the real userbot/ directory is untouched.
'use strict';

const { execFile, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const LOGIN_PY = path.join(ROOT, 'userbot', 'login.py');
const LOGIN_JS = path.join(ROOT, 'userbot-login.js');
const INSTALL_SH = path.join(ROOT, 'scripts', 'install-userbot.sh');
const { parseStreamRequest, streamRequestReply } = require(path.join(ROOT, 'stream.js'));
const loginJs = require(LOGIN_JS);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v4-userbot-'));
const testEnv = { ...process.env, USERBOT_SESSION_DIR: tmpDir };

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, extra) {
  if (cond) { passed++; console.log(`  ok: ${name}`); }
  else { failed++; failures.push(name); console.log(`  FAIL: ${name}${extra ? ' — ' + extra : ''}`); }
}

function runPy(args, env) {
  const r = spawnSync('python3', [LOGIN_PY, ...args], {
    encoding: 'utf8', timeout: 30000, env: env || testEnv,
  });
  return r;
}

function parseOneLineJson(stdout) {
  const lines = String(stdout || '').trim().split('\n').filter(Boolean);
  if (lines.length !== 1) return { _lines: lines.length };
  try { return JSON.parse(lines[0]); } catch { return { _badJson: true }; }
}

async function main() {
  console.log('== parseStreamRequest ==');
  // The real user message from the phone test: mkv link + rtmps URL.
  const real = parseStreamRequest(
    'اینو استریم کن بدون محدودیت زمانی جوین اعضا '
    + 'https://example.com/film.mkv '
    + 'rtmps://dc1.rtmp.t.me/s/1234567890:abcdef');
  check('mkv link + rtmps URL -> intent, first media URL is the mkv link',
    real && real.intent === true && real.url === 'https://example.com/film.mkv' && real.kind === 'mkv',
    JSON.stringify(real));
  const rtmpOnly = parseStreamRequest('اینو استریم کن rtmps://dc1.rtmp.t.me/s/1234567890:abcdef');
  check('rtmps-only request -> intent, url is the rtmps URL, kind rtmp',
    rtmpOnly && rtmpOnly.intent === true && rtmpOnly.url === 'rtmps://dc1.rtmp.t.me/s/1234567890:abcdef' && rtmpOnly.kind === 'rtmp',
    JSON.stringify(rtmpOnly));
  const mp4 = parseStreamRequest('لطفاً این فیلم رو تو گروه پخش کن https://cdn.example.com/a.mp4?x=1');
  check('mp4 link with query string -> intent, url kept whole, kind mp4',
    mp4 && mp4.intent === true && mp4.url === 'https://cdn.example.com/a.mp4?x=1' && mp4.kind === 'mp4',
    JSON.stringify(mp4));
  const noUrl = parseStreamRequest('می‌خوام یه فیلم تو یه گروه استریم کنی');
  check('Persian intent without a link -> intent, url null',
    noUrl && noUrl.intent === true && noUrl.url === null && noUrl.kind === null,
    JSON.stringify(noUrl));
  check('unrelated text -> null',
    parseStreamRequest('هوا امروز چطوره؟') === null);
  check('a bare link with no stream words -> null',
    parseStreamRequest('https://example.com/film.mkv') === null);
  check('a non-media link with stream words -> intent, url null',
    (() => { const r = parseStreamRequest('استریم کن https://example.com/page.html'); return r && r.intent === true && r.url === null; })());

  console.log('== streamRequestReply ==');
  const notLoggedIn = streamRequestReply({ loggedIn: false, env: { telethon: true } });
  check('not logged in -> names /userbot login, no generic error',
    /\/userbot/.test(notLoggedIn) && !/یه مشکلی پیش اومد/.test(notLoggedIn), notLoggedIn);
  const noTelethon = streamRequestReply({ loggedIn: true, env: { telethon: false } });
  check('telethon missing -> names install-userbot.sh',
    /install-userbot\.sh/.test(noTelethon) && /Telethon/.test(noTelethon), noTelethon);
  const ready = streamRequestReply({ loggedIn: true, env: { telethon: true, pytgcalls: true }, url: 'https://example.com/f.mkv', kind: 'mkv' });
  check('ready -> confirming start, mentions the file kind',
    /شروع می‌کنم/.test(ready) && /mkv/.test(ready), ready);
  const readyNoPytgcalls = streamRequestReply({ loggedIn: true, env: { telethon: true, pytgcalls: false }, url: 'https://example.com/f.mkv', kind: 'mkv' });
  check('ready without pytgcalls -> says video needs it, file fallback named',
    /py-tgcalls/.test(readyNoPytgcalls) && /فایل/.test(readyNoPytgcalls), readyNoPytgcalls);
  const readyNoUrl = streamRequestReply({ loggedIn: true, env: { telethon: true, pytgcalls: true } });
  check('ready but no link -> asks for the link plainly',
    /لینک/.test(readyNoUrl) && /نفرستادی/.test(readyNoUrl), readyNoUrl);

  console.log('== login.py --status (no session) ==');
  const st = runPy(['--status']);
  const stJson = parseOneLineJson(st.stdout);
  check('status with no session -> single-line JSON, logged_in false',
    st.status === 0 && stJson.ok === true && stJson.logged_in === false && stJson.account === null,
    `exit=${st.status} out=${JSON.stringify(st.stdout)} err=${st.stderr}`);
  check('status prints nothing to stderr', !String(st.stderr || '').trim());

  console.log('== login.py bad args ==');
  const bad = runPy([]);
  const badJson = parseOneLineJson(bad.stdout);
  check('no subcommand -> single-line JSON error bad_args, exit non-zero',
    bad.status !== 0 && badJson.ok === false && badJson.error === 'bad_args',
    `exit=${bad.status} out=${JSON.stringify(bad.stdout)}`);
  const bad2 = runPy(['start']);
  const bad2Json = parseOneLineJson(bad2.stdout);
  check('start without --phone -> single-line JSON error bad_args',
    bad2.status !== 0 && bad2Json.ok === false && bad2Json.error === 'bad_args',
    `exit=${bad2.status} out=${JSON.stringify(bad2.stdout)}`);
  const bad3 = runPy(['complete', '--phone', '+989121234567', '--hash', 'h']);
  const bad3Json = parseOneLineJson(bad3.stdout);
  check('complete without --code -> single-line JSON error bad_args',
    bad3.status !== 0 && bad3Json.ok === false && bad3Json.error === 'bad_args',
    `exit=${bad3.status} out=${JSON.stringify(bad3.stdout)}`);

  console.log('== login.py start error mapping (offline, deterministic) ==');
  const noCredsEnv = { ...testEnv };
  delete noCredsEnv.USERBOT_API_ID;
  delete noCredsEnv.USERBOT_API_HASH;
  const nc = runPy(['start', '--phone', '+989121234567'], noCredsEnv);
  const ncJson = parseOneLineJson(nc.stdout);
  check('start without api creds -> missing_api_credentials, no secret in output',
    ncJson.ok === false && ncJson.error === 'missing_api_credentials'
    && !/98912/.test(nc.stdout) && !/api/i.test(nc.stdout.replace('missing_api_credentials', '')),
    `out=${JSON.stringify(nc.stdout)}`);
  const dummyEnv = { ...testEnv, USERBOT_API_ID: '123', USERBOT_API_HASH: 'dummyhash' };
  const badPhone = runPy(['start', '--phone', 'not-a-phone'], dummyEnv);
  const badPhoneJson = parseOneLineJson(badPhone.stdout);
  check('start with an invalid phone -> phone_invalid (validated before any import/network)',
    badPhoneJson.ok === false && badPhoneJson.error === 'phone_invalid',
    `out=${JSON.stringify(badPhone.stdout)}`);

  console.log('== userbot-login.js status() (no session) ==');
  process.env.USERBOT_SESSION_DIR = tmpDir;
  const jsStatus = await loginJs.status();
  check('status() with no session -> loggedIn false, account null',
    jsStatus.loggedIn === false && jsStatus.account === null,
    JSON.stringify(jsStatus));
  // startLogin inherits process.env; run it in a child so the parent env stays intact.
  const child = spawnSync(process.execPath, ['-e',
    'const l=require(process.argv[1]);'
    + 'delete process.env.USERBOT_API_ID; delete process.env.USERBOT_API_HASH;'
    + 'l.startLogin("+989121234567").then(r=>console.log(JSON.stringify(r)));',
    LOGIN_JS], { encoding: 'utf8', timeout: 30000, env: { ...process.env, USERBOT_SESSION_DIR: tmpDir } });
  let childJson = null;
  try { childJson = JSON.parse(String(child.stdout || '').trim()); } catch { /* checked below */ }
  check('startLogin() without creds -> ok:false with a specific Persian reason (no generic error)',
    childJson && childJson.ok === false && typeof childJson.error === 'string'
    && childJson.error.length > 10 && !/یه مشکلی پیش اومد/.test(childJson.error),
    `out=${JSON.stringify(child.stdout)} err=${child.stderr}`);

  console.log('== scripts/install-userbot.sh ==');
  check('install script exists', fs.existsSync(INSTALL_SH));
  let executable = false;
  try { fs.accessSync(INSTALL_SH, fs.constants.X_OK); executable = true; } catch { /* no */ }
  check('install script is executable', executable);
  const sh = fs.readFileSync(INSTALL_SH, 'utf8');
  check('install script mentions telethon + py-tgcalls + ffmpeg',
    /telethon/.test(sh) && /py-tgcalls/.test(sh) && /ffmpeg/.test(sh));

  console.log('== session file hygiene ==');
  check('no real session file was created in userbot/', !fs.existsSync(path.join(ROOT, 'userbot', '989121234567.session')));
  check('no session file was created in the temp dir either (offline paths never sign in)',
    fs.readdirSync(tmpDir).filter((f) => f.endsWith('.session')).length === 0);

  console.log('== user-site quirk (VM sets PYTHONNOUSERSITE=1) ==');
  // A `pip install --user` lands in ~/.local but is invisible to
  // python3 while PYTHONNOUSERSITE=1 — the wrapper and the install
  // script must re-enable it, or a correctly installed Telethon
  // still fails to import. Guard the fix, don't re-test Python.
  const wrapperSrc = fs.readFileSync(LOGIN_JS, 'utf8');
  check('userbot-login.js spawns python with PYTHONNOUSERSITE=0',
    /PYTHONNOUSERSITE: '0'/.test(wrapperSrc));
  const installSrc = fs.readFileSync(INSTALL_SH, 'utf8');
  check('install-userbot.sh exports PYTHONNOUSERSITE=0',
    /export PYTHONNOUSERSITE=0/.test(installSrc));
  const telethonHere = spawnSync('python3', ['-c', 'import telethon; print(telethon.__version__)'], {
    encoding: 'utf8', timeout: 30000, env: { ...process.env, PYTHONNOUSERSITE: '0' },
  });
  check('telethon imports with PYTHONNOUSERSITE=0 on this VM (installed by the script run)',
    telethonHere.status === 0 && /^1\./.test(String(telethonHere.stdout || '').trim()),
    `status=${telethonHere.status} out=${JSON.stringify(telethonHere.stdout)}`);

  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  console.log(`\n${passed} passed, ${failed} failed${failed ? ' — ' + failures.join('; ') : ''}`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error('test crashed:', e && e.message ? e.message : e);
  process.exit(1);
});
