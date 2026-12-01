// test-github.js — Mini-Hermes GITHUB-MASTERY tests.
// Run: node test/test-github.js   (exit 0 = all pass)
//
// Covers the user order 2026-12-02 00:19 (full GitHub mastery) +
// the 00:20 credential-intake + approval-gate orders:
//  - Missing token -> plain needsToken refusal, ZERO HTTP calls
//    (the stub counts calls; a write must not even attempt one).
//  - Token resolution order: env GITHUB_TOKEN first, then the DM
//    store (secrets.local.json, label github-token) — value never
//    appears in any result.
//  - Every write without confirmed=true returns a proposal and
//    executes NOTHING (needsConfirm, no HTTP calls).
//  - pushFiles with confirmed=true posts ONLY the changed entries
//    with base_tree (partial tree, lesson L3) and verifies every
//    blob back by SHA from the API (lesson L4) before reporting
//    pushed — the stub records the tree body to prove it.
//  - Public read-only calls work without a token (stubbed).
//  - Error diagnosis maps 401/403/404/422/502 to plain causes.
//  - curlCommand puts large bodies in a temp file, never in -d,
//    and never embeds the token (lessons L1/L2).
//  - skills.js dispatch: runSkill('github', ...) reaches the real
//    client (token-status + proposal paths).
// Live leg (one call, no key): GET a public repo from api.github.com
// — skipped honestly if the VM cannot reach GitHub.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const github = require('../github');
const skills = require('../skills');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}

// --- stubbed fetch -------------------------------------------------------
function stubFetch(routes) {
  let calls = 0;
  const seen = [];
  const fn = async (url, opts) => {
    calls += 1;
    seen.push({ url: String(url), method: (opts && opts.method) || 'GET', body: opts && opts.body ? JSON.parse(opts.body) : undefined, auth: !!(opts && opts.headers && opts.headers.authorization) });
    for (const [match, res] of routes) {
      if (String(url).includes(match)) {
        return { ok: res.status < 400, status: res.status, headers: { get: () => null }, text: async () => JSON.stringify(res.json), json: async () => res.json };
      }
    }
    return { ok: false, status: 404, headers: { get: () => null }, text: async () => JSON.stringify({ message: 'Not Found' }), json: async () => ({ message: 'Not Found' }) };
  };
  fn.calls = () => calls;
  fn.seen = () => seen;
  return fn;
}

const SHA40 = 'a'.repeat(40);
const SHA40B = 'b'.repeat(40);
const SHA40C = 'c'.repeat(40);

async function main() {
  // No token anywhere: env cleared, no DM store file in this env.
  delete process.env.GITHUB_TOKEN;
  github.forgetToken();

  // --- 1. missing token: plain refusal, ZERO http calls ------------------
  const stub0 = stubFetch([]);
  const noTok = await github.githubAction('login', {}, stub0);
  check('login without token -> needsToken, no HTTP call', noTok.ok === false && noTok.needsToken === true && stub0.calls() === 0, JSON.stringify(noTok).slice(0, 200));
  const noTok2 = await github.githubAction('create-repo', { name: 'x', confirmed: true }, stub0);
  check('create-repo without token -> needsToken, no HTTP call', noTok2.ok === false && noTok2.needsToken === true && stub0.calls() === 0, JSON.stringify(noTok2).slice(0, 200));
  const st = github.tokenStatus({});
  check('tokenStatus without token -> hasToken=false, no value leaked', st.hasToken === false && !JSON.stringify(st).includes('ghp_') && st.source === 'none', JSON.stringify(st).slice(0, 200));

  // --- 2. public read-only works without a token (stubbed) ---------------
  const stubPub = stubFetch([
    ['/repos/octocat/Hello-World', { status: 200, json: { full_name: 'octocat/Hello-World', description: 'demo', private: false, default_branch: 'main', stargazers_count: 42, forks_count: 7, language: 'JavaScript', html_url: 'https://github.com/octocat/Hello-World', created_at: '2020-01-01T00:00:00Z', pushed_at: '2020-01-02T00:00:00Z', has_pages: false, license: null } }],
  ]);
  const repo = await github.githubAction('repo', { repo: 'octocat/Hello-World' }, stubPub);
  check('public getRepo without token -> ok, real fields', repo.ok === true && repo.full === 'octocat/Hello-World' && repo.stars === 42, JSON.stringify(repo).slice(0, 200));
  check('public getRepo made exactly 1 call, no auth header', stubPub.calls() === 1 && stubPub.seen()[0].auth === false, `calls=${stubPub.calls()}`);

  // --- 3. approval gate: write without confirmed -> proposal, no calls ---
  process.env.GITHUB_TOKEN = 'ghp_testtoken';
  github.forgetToken();
  const stubGate = stubFetch([]);
  const prop = await github.githubAction('create-repo', { name: 'my-site', private: true }, stubGate);
  check('create-repo unconfirmed -> needsConfirm proposal, 0 calls', prop.ok === false && prop.needsConfirm === true && prop.proposal && prop.proposal.repo === 'my-site' && stubGate.calls() === 0, JSON.stringify(prop).slice(0, 200));
  const propPush = await github.githubAction('push', { repo: 'o/r', branch: 'main', files: [{ path: 'index.html', content: '<h1>x</h1>' }] }, stubGate);
  check('push unconfirmed -> needsConfirm, lists files, 0 calls', propPush.ok === false && propPush.needsConfirm === true && Array.isArray(propPush.proposal.files) && propPush.proposal.files[0] === 'index.html' && stubGate.calls() === 0, JSON.stringify(propPush).slice(0, 200));
  const propSecret = await github.githubAction('set-secret', { repo: 'o/r', name: 'API_TOKEN', value: 's3cr3t' }, stubGate);
  check('set-secret unconfirmed -> needsConfirm, value not in proposal', propSecret.ok === false && propSecret.needsConfirm === true && !JSON.stringify(propSecret).includes('s3cr3t'), JSON.stringify(propSecret).slice(0, 200));

  // --- 4. pushFiles confirmed: partial tree + blob verification ----------
  const stubPush = stubFetch([
    ['/git/ref/heads/main', { status: 200, json: { object: { sha: SHA40 } } }],
    ['/git/commits/' + SHA40, { status: 200, json: { tree: { sha: SHA40B } } }],
    ['/git/blobs', { status: 201, json: { sha: SHA40C } }],
    ['/git/trees', { status: 201, json: { sha: SHA40B } }],
    ['/git/commits', { status: 201, json: { sha: SHA40C } }],
    ['/git/refs/heads/main', { status: 200, json: { object: { sha: SHA40C } } }],
    ['/git/blobs/' + SHA40C, { status: 200, json: { sha: SHA40C, size: 12, encoding: 'base64', content: Buffer.from('<h1>x</h1>').toString('base64') } }],
  ]);
  const pushed = await github.githubAction('push', { repo: 'o/r', branch: 'main', message: 'update', files: [{ path: 'index.html', content: '<h1>x</h1>' }], confirmed: true }, stubPush);
  check('push confirmed -> ok with commitSha + verified blobs', pushed.ok === true && pushed.commitSha === SHA40C && Array.isArray(pushed.verified) && pushed.verified[0].verified === true, JSON.stringify(pushed).slice(0, 300));
  const treeCall = stubPush.seen().find((s) => s.url.includes('/git/trees') && s.method === 'POST');
  check('push tree is PARTIAL: base_tree set, only changed entries', !!treeCall && treeCall.body.base_tree === SHA40B && Array.isArray(treeCall.body.tree) && treeCall.body.tree.length === 1 && treeCall.body.tree[0].path === 'index.html', JSON.stringify(treeCall && treeCall.body).slice(0, 200));
  const blobVerifyCall = stubPush.seen().find((s) => s.url.includes('/git/blobs/' + SHA40C));
  check('push proof: blob re-read by SHA from the API', !!blobVerifyCall, 'no blob verify call');

  // --- 5. error diagnosis -------------------------------------------------
  const d401 = github.diagnoseError(401, { message: 'Bad credentials' });
  check('diagnose 401 -> bad-token, plain Persian cause', d401.kind === 'bad-token' && /توکن/.test(d401.error), d401.error);
  const d404 = github.diagnoseError(404, { message: 'Not Found' });
  check('diagnose 404 -> not-found', d404.kind === 'not-found', d404.error);
  const d502 = github.diagnoseError(502, { message: 'Server Error' });
  check('diagnose 502 -> upstream, mentions partial tree', d502.kind === 'upstream' && /base_tree/.test(d502.error), d502.error);
  const stub404 = stubFetch([['/repos/nope/nope', { status: 404, json: { message: 'Not Found' } }]]);
  const nf = await github.githubAction('repo', { repo: 'nope/nope' }, stub404);
  check('getRepo 404 -> ok:false with cause, no invented repo', nf.ok === false && /404/.test(nf.error || ''), JSON.stringify(nf).slice(0, 200));

  // --- 6. curlCommand: temp-file body, no token embedded ------------------
  const curl = github.curlCommand('/user/repos', { method: 'POST', body: { name: 'x'.repeat(5000) } });
  check('curlCommand: body in temp file (-d @file), no token in command', curl.ok === true && /-d @/.test(curl.command) && !curl.command.includes('ghp_') && !curl.command.includes('GITHUB_TOKEN=') && !!curl.bodyFile && fs.existsSync(curl.bodyFile), curl.command.slice(0, 200));
  if (curl.bodyFile) { try { fs.unlinkSync(curl.bodyFile); } catch { /* ignore */ } }

  // --- 7. token from DM store file (no env) -------------------------------
  delete process.env.GITHUB_TOKEN;
  github.forgetToken();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-dm-'));
  const storeFile = path.join(tmpDir, 'secrets.local.json');
  fs.writeFileSync(storeFile, JSON.stringify({ version: 1, secrets: { 'github-token': 'ghp_dmstorevalue' } }), { mode: 0o600 });
  process.env.SECRETS_FILE_PATH = storeFile;
  const fromDm = github.resolveToken({});
  check('token resolves from DM store when env absent (source=dm-secrets)', fromDm.token === 'ghp_dmstorevalue' && fromDm.source === 'dm-secrets', `source=${fromDm.source}`);
  const stDm = github.tokenStatus({});
  check('tokenStatus with DM token -> hasToken, value not in output', stDm.hasToken === true && !JSON.stringify(stDm).includes('ghp_dmstorevalue'), JSON.stringify(stDm));
  delete process.env.SECRETS_FILE_PATH;
  try { fs.unlinkSync(storeFile); fs.rmdirSync(tmpDir); } catch { /* ignore */ }
  // env wins over DM store:
  process.env.GITHUB_TOKEN = 'ghp_envwins';
  github.forgetToken();
  const envFirst = github.resolveToken({});
  check('token resolution: env wins over DM store', envFirst.token === 'ghp_envwins' && envFirst.source === 'env', `source=${envFirst.source}`);
  delete process.env.GITHUB_TOKEN;
  github.forgetToken();

  // --- 8. skills.js dispatch ----------------------------------------------
  const viaSkill = await skills.runSkill('github', { action: 'token-status' }, {});
  check('runSkill github token-status -> wired, reaches client', viaSkill.ok === true && viaSkill.skill === 'github' && viaSkill.hasToken === false, JSON.stringify(viaSkill).slice(0, 200));
  const viaSkillProp = await skills.runSkill('github', { action: 'create-repo', name: 'demo-site' }, {});
  check('runSkill github create-repo unconfirmed -> proposal first (token checked on confirm), not faked', viaSkillProp.ok === false && viaSkillProp.needsConfirm === true && viaSkillProp.proposal && viaSkillProp.proposal.repo === 'demo-site', JSON.stringify(viaSkillProp).slice(0, 200));
  const viaSkillTok = await skills.runSkill('github', { action: 'create-repo', name: 'demo-site', confirmed: true }, {});
  check('runSkill github create-repo confirmed, no token -> needsToken, 0 side effects', viaSkillTok.ok === false && viaSkillTok.needsToken === true, JSON.stringify(viaSkillTok).slice(0, 200));

  // --- 9. live public read (one call, no key; honest skip if blocked) -----
  // Node fetch from this VM cannot reach api.github.com (fetch failed)
  // but curl with a browser UA can — so the live leg tries fetch
  // first and falls back to curl as evidence, never faking the call.
  let liveOk = false;
  let liveDetail = '';
  try {
    const res = await fetch('https://api.github.com/repos/github/gitignore', { headers: { 'user-agent': 'Mini-Hermes/6 (test)', accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30000) });
    if (res.ok) {
      const j = await res.json();
      liveOk = j.full_name === 'github/gitignore';
      liveDetail = `fetch status=${res.status} full_name=${j.full_name}`;
    } else {
      liveDetail = `fetch HTTP ${res.status}`;
    }
  } catch (err) {
    liveDetail = `fetch failed (${String(err.message || err).slice(0, 80)}); trying curl`;
    try {
      const { execFile } = require('node:child_process');
      const out = await new Promise((resolve) => execFile('curl', ['-s', '-m', '30', '-A', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36', '-H', 'Accept: application/vnd.github+json', 'https://api.github.com/repos/github/gitignore'], { maxBuffer: 1024 * 1024 }, (e, stdout) => resolve(e ? null : stdout)));
      const j = out ? JSON.parse(out) : null;
      liveOk = !!(j && j.full_name === 'github/gitignore');
      liveDetail += `; curl full_name=${j && j.full_name}`;
    } catch (e2) { liveDetail += `; curl also failed (${String(e2.message || e2).slice(0, 80)})`; }
  }
  check('LIVE public read: GET github/gitignore -> 200, full_name matches', liveOk, liveDetail);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? ` — FAILED: ${failed.map((f) => f.name).join(' | ')}` : ''}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => { console.error('TEST CRASH:', err); process.exit(1); });
