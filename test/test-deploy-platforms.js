// test/test-deploy-platforms.js — DEPLOY-PLATFORMS tests (standalone, OFFLINE).
// Run: node test/test-deploy-platforms.js (exit 0 = all pass).
// Covers the DEPLOY-PLATFORMS work (user order 2026-12-02 00:21: Vercel,
// Netlify, Supabase and similar tools). Everything runs against a stubbed
// fetch: no network, no real token. The dummy token ('test-key-dummy-123')
// is set on process.env only for the test run and restored afterwards —
// it is never written to a file and never leaves this process. The tests
// assert the honesty rules directly: missing token = plain refusal with
// NO http call; mutating calls without confirm = needsConfirm with NO
// http call; a deploy is "live" only when the stubbed live URL returns
// 200; and no result ever contains the dummy token value.
'use strict';

const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dp = require('../deploy-platforms');
const skills = require('../skills');

const TMP = path.join(os.tmpdir(), `mini-hermes-deploy-${Date.now()}`);
fs.mkdirSync(TMP, { recursive: true });

const DUMMY = 'test-key-dummy-123';
// Env-var names per platform (used by the missing-token assertion below).
const PLATFORMS_ENV = {
  vercel: 'VERCEL_TOKEN', netlify: 'NETLIFY_TOKEN', supabase: 'SUPABASE_ACCESS_TOKEN',
  railway: 'RAILWAY_TOKEN', render: 'RENDER_API_KEY', fly: 'FLY_API_TOKEN', heroku: 'HEROKU_API_KEY',
};
const TOKEN_VARS = ['VERCEL_TOKEN', 'NETLIFY_TOKEN', 'SUPABASE_ACCESS_TOKEN', 'RAILWAY_TOKEN', 'RENDER_API_KEY', 'FLY_API_TOKEN', 'HEROKU_API_KEY'];
const SAVED_ENV = {};
for (const v of TOKEN_VARS) SAVED_ENV[v] = process.env[v];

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

function clearTokens() {
  for (const v of TOKEN_VARS) delete process.env[v];
}
function setToken(v) { process.env[v] = DUMMY; }

function jsonRes(status, obj) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(obj) };
}

// Stub fetch: records every call; routes by URL substring.
function makeStub(handler) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || 'GET', body: opts.body });
    return handler(String(url), opts, calls);
  };
  return { fetchImpl, calls };
}

function assertNoTokenLeak(obj, where) {
  const s = JSON.stringify(obj);
  assert.ok(!s.includes(DUMMY), `${where}: result leaks the token value`);
}

(async () => {
  clearTokens();

  await check('listPlatforms returns all 7 platforms', () => {
    const ps = dp.listPlatforms();
    assert.strictEqual(ps.length, 7);
    assert.deepStrictEqual(ps.map((p) => p.key), ['vercel', 'netlify', 'supabase', 'railway', 'render', 'fly', 'heroku']);
    for (const p of ps) assert.ok(p.env && p.free, `platform ${p.key} missing env/free`);
  });

  await check('missing token = plain refusal, NO http call (all platforms)', async () => {
    const { fetchImpl, calls } = makeStub(() => jsonRes(200, {}));
    for (const key of ['vercel', 'netlify', 'supabase', 'railway', 'render', 'fly', 'heroku']) {
      const r = dp.tokenFor(key, {});
      assert.strictEqual(r.ok, false, key);
      assert.strictEqual(r.missingToken, true, key);
      assert.ok(r.error.includes(PLATFORMS_ENV[key]), `${key} error must name its env var`);
    }
    const r = await dp.vercelListProjects(fetchImpl, {});
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.missingToken, true);
    assert.strictEqual(calls.length, 0, 'no HTTP call may happen without a token');
  });

  await check('vercel list projects via stubbed fetch', async () => {
    setToken('VERCEL_TOKEN');
    const { fetchImpl, calls } = makeStub((url) => {
      assert.ok(url.includes('/v9/projects'), 'must hit Vercel projects endpoint');
      return jsonRes(200, { projects: [{ id: 'prj_1', name: 'demo', framework: 'nextjs', updatedAt: 1 }] });
    });
    const r = await dp.vercelListProjects(fetchImpl, {});
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.count, 1);
    assert.strictEqual(r.projects[0].name, 'demo');
    assert.strictEqual(calls.length, 1);
    assert.ok(!String(calls[0].body || '').includes(DUMMY), 'token must not be in the body');
    assertNoTokenLeak(r, 'vercelListProjects');
    clearTokens();
  });

  await check('vercel create deployment without confirm = needsConfirm, no HTTP call', async () => {
    setToken('VERCEL_TOKEN');
    const { fetchImpl, calls } = makeStub(() => jsonRes(200, {}));
    const r = await dp.vercelCreateDeployment({ name: 'demo', files: [{ file: 'index.html', data: '<h1>hi</h1>' }] }, fetchImpl, {});
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.needsConfirm, true);
    assert.strictEqual(r.proposal.platform, 'vercel');
    assert.strictEqual(calls.length, 0);
    clearTokens();
  });

  await check('vercel create + waitReady + live verify (stubbed, READY + 200)', async () => {
    setToken('VERCEL_TOKEN');
    const { fetchImpl, calls } = makeStub((url, opts) => {
      if (url.includes('/v13/deployments') && opts.method === 'POST') return jsonRes(200, { uid: 'dpl_x', url: 'demo-x.vercel.app', name: 'demo', readyState: 'BUILDING', state: 'BUILDING' });
      if (url.includes('/v13/deployments/dpl_x')) return jsonRes(200, { uid: 'dpl_x', url: 'demo-x.vercel.app', name: 'demo', readyState: 'READY', state: 'READY' });
      if (url === 'https://demo-x.vercel.app') return jsonRes(200, '<h1>hi</h1>');
      throw new Error(`unexpected URL ${url}`);
    });
    const created = await dp.vercelCreateDeployment({ name: 'demo', files: [{ file: 'index.html', data: '<h1>hi</h1>' }] }, fetchImpl, { confirm: true });
    assert.strictEqual(created.ok, true);
    assert.strictEqual(created.deployment.id, 'dpl_x');
    const waited = await dp.vercelWaitReady('dpl_x', fetchImpl, { confirm: true, intervalMs: 1, timeoutMs: 5000 });
    assert.strictEqual(waited.ok, true);
    assert.strictEqual(waited.live.live, true);
    assert.strictEqual(waited.live.status, 200);
    assert.ok(calls.some((c) => c.url === 'https://demo-x.vercel.app'), 'live URL must actually be fetched');
    assertNoTokenLeak(waited, 'vercelWaitReady');
    clearTokens();
  });

  await check('vercel create refuses binary/oversize files honestly', async () => {
    setToken('VERCEL_TOKEN');
    const { fetchImpl, calls } = makeStub(() => jsonRes(200, {}));
    const big = await dp.vercelCreateDeployment({ name: 'demo', files: [{ file: 'big.bin', data: 'x'.repeat(1024 * 1024 + 1) }] }, fetchImpl, { confirm: true });
    assert.strictEqual(big.ok, false);
    assert.ok(big.error.includes('۱ مگابایت') || big.error.includes('vercel deploy'));
    assert.strictEqual(calls.length, 0);
    clearTokens();
  });

  await check('netlify deploy dir via file-digest method (stubbed)', async () => {
    setToken('NETLIFY_TOKEN');
    const dir = path.join(TMP, 'site');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), '<h1>hello</h1>');
    fs.writeFileSync(path.join(dir, 'style.css'), 'body { color: red; }');
    const cssSha = crypto.createHash('sha1').update(fs.readFileSync(path.join(dir, 'style.css'))).digest('hex');
    const { fetchImpl, calls } = makeStub((url, opts) => {
      if (url.includes('/sites/site_1/deploys') && opts.method === 'POST') {
        const manifest = JSON.parse(opts.body).files;
        assert.ok(manifest['index.html'] && manifest['style.css'], 'manifest must list both files');
        return jsonRes(200, { id: 'dep_1', required: [cssSha] });
      }
      if (url.includes('/deploys/dep_1/files/style.css') && opts.method === 'PUT') return jsonRes(200, {});
      if (url.includes('/sites/site_1/deploys/dep_1')) return jsonRes(200, { id: 'dep_1', state: 'ready', deploy_ssl_url: 'https://demo-site.netlify.app' });
      if (url === 'https://demo-site.netlify.app') return jsonRes(200, '<h1>hello</h1>');
      throw new Error(`unexpected URL ${url}`);
    });
    const r = await dp.netlifyDeployDir('site_1', dir, fetchImpl, { confirm: true, intervalMs: 1, timeoutMs: 5000 });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.deploy.state, 'ready');
    assert.strictEqual(r.uploaded, 1, 'only the required file is uploaded');
    assert.strictEqual(r.live.live, true);
    assertNoTokenLeak(r, 'netlifyDeployDir');
    clearTokens();
  });

  await check('netlify deploy dir refuses a folder without index.html', async () => {
    setToken('NETLIFY_TOKEN');
    const dir = path.join(TMP, 'noindex');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
    const { fetchImpl, calls } = makeStub(() => jsonRes(200, {}));
    const r = await dp.netlifyDeployDir('site_1', dir, fetchImpl, { confirm: true });
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.includes('index.html'));
    assert.strictEqual(calls.length, 0);
    clearTokens();
  });

  await check('netlify env var uses the array body shape (verified API shape)', async () => {
    setToken('NETLIFY_TOKEN');
    const { fetchImpl, calls } = makeStub((url, opts) => {
      assert.ok(url.includes('/accounts/acc_1/env'), 'must hit account env endpoint');
      const body = JSON.parse(opts.body);
      assert.ok(Array.isArray(body), 'env body must be an ARRAY');
      assert.strictEqual(body[0].key, 'API_KEY');
      assert.strictEqual(body[0].values[0].value, 'v1');
      assert.strictEqual(body[0].values[0].context, 'all');
      return jsonRes(200, [{ key: 'API_KEY' }]);
    });
    const r = await dp.netlifySetEnvVar('acc_1', 'API_KEY', 'v1', fetchImpl, { confirm: true, siteId: 'site_1' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.includes('site_id=site_1'), 'site scope must be a query param');
    clearTokens();
  });

  await check('supabase write query without confirm = needsConfirm, no HTTP call', async () => {
    setToken('SUPABASE_ACCESS_TOKEN');
    const { fetchImpl, calls } = makeStub(() => jsonRes(200, {}));
    const r = await dp.supabaseMgmtRunQuery('ref_1', 'DELETE FROM t WHERE id = 1', fetchImpl, {});
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.needsConfirm, true);
    assert.ok(r.proposal.query.includes('DELETE'));
    assert.strictEqual(calls.length, 0);
    const read = await dp.supabaseMgmtRunQuery('ref_1', 'SELECT 1', fetchImpl, {});
    assert.strictEqual(read.ok, true);
    assert.strictEqual(calls.length, 1, 'read queries run without approval');
    clearTokens();
  });

  await check('railway create project without teamId refuses plainly', async () => {
    setToken('RAILWAY_TOKEN');
    const { fetchImpl, calls } = makeStub(() => jsonRes(200, {}));
    const r = await dp.railwayCreateProject('demo', '', fetchImpl, { confirm: true });
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.includes('teamId') || r.error.includes('workspace'));
    assert.strictEqual(calls.length, 0);
    clearTokens();
  });

  await check('railway variableUpsert sends name (not key) + skipDeploys', async () => {
    setToken('RAILWAY_TOKEN');
    const { fetchImpl, calls } = makeStub((url, opts) => {
      const body = JSON.parse(opts.body);
      assert.ok(body.query.includes('variableUpsert'), 'must use variableUpsert');
      assert.ok(body.query.includes('name: "API_KEY"'), 'mutation must use name, not key');
      assert.ok(body.query.includes('skipDeploys: true'), 'skipDeploys must be passed through');
      return jsonRes(200, { data: { variableUpsert: true } });
    });
    const r = await dp.railwaySetEnvVar('p1', 'e1', 's1', 'API_KEY', 'v1', fetchImpl, { confirm: true, skipDeploys: true });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(calls.length, 1);
    clearTokens();
  });

  await check('render free web service refused plainly (API rule), static site allowed', async () => {
    setToken('RENDER_API_KEY');
    const { fetchImpl, calls } = makeStub(() => jsonRes(200, { service: { id: 'srv_1', name: 'demo', type: 'static_site' } }));
    const free = await dp.renderCreateService({ type: 'web_service', name: 'demo', ownerId: 'own_1', repo: 'https://github.com/u/r', planType: 'free' }, fetchImpl, { confirm: true });
    assert.strictEqual(free.ok, false);
    assert.ok(free.error.includes('Free') || free.error.includes('داشبورد'));
    assert.strictEqual(calls.length, 0, 'refused before any HTTP call');
    const site = await dp.renderCreateService({ type: 'static_site', name: 'demo', ownerId: 'own_1', repo: 'https://github.com/u/r' }, fetchImpl, { confirm: true });
    assert.strictEqual(site.ok, true);
    assert.strictEqual(site.service.id, 'srv_1');
    clearTokens();
  });

  await check('heroku deploy dir without confirm = needsConfirm, no HTTP call', async () => {
    setToken('HEROKU_API_KEY');
    const { fetchImpl, calls } = makeStub(() => jsonRes(200, {}));
    const r = await dp.herokuDeployDir('demo-app', TMP, fetchImpl, {});
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.needsConfirm, true);
    assert.strictEqual(calls.length, 0);
    clearTokens();
  });

  await check('fly create machine without image refuses plainly', async () => {
    setToken('FLY_API_TOKEN');
    const { fetchImpl, calls } = makeStub(() => jsonRes(200, {}));
    const r = await dp.flyCreateMachine('demo-app', {}, fetchImpl, { confirm: true });
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.includes('ایمیج'));
    assert.strictEqual(calls.length, 0);
    clearTokens();
  });

  await check('diagnoseLogText matches known causes, unknown log says so', () => {
    const a = dp.diagnoseLogText('Error: Cannot find module \'express\'\n at foo.js:1');
    assert.strictEqual(a.diagnosed, true);
    assert.ok(a.cause.includes('ماژول') && a.fix.includes('package.json'));
    const b = dp.diagnoseLogText('Error: EADDRINUSE: address already in use :::3000');
    assert.strictEqual(b.diagnosed, true);
    assert.ok(b.fix.includes('process.env.PORT'));
    const c = dp.diagnoseLogText('something totally unfamiliar happened 42');
    assert.strictEqual(c.diagnosed, false);
    assert.ok(c.logTail.includes('something totally unfamiliar'));
    const d = dp.diagnoseLogText('');
    assert.strictEqual(d.ok, false);
  });

  await check('deployFromDir refuses git-backed platforms honestly (no token, no call)', async () => {
    const { fetchImpl, calls } = makeStub(() => jsonRes(200, {}));
    for (const p of ['railway', 'render', 'fly', 'supabase']) {
      const r = await dp.deployFromDir(p, TMP, {}, fetchImpl, { confirm: true });
      assert.strictEqual(r.ok, false, p);
      assert.ok(r.error.length > 20, p);
    }
    assert.strictEqual(calls.length, 0);
  });

  await check('verifyLiveUrl: 200 = live, failure = not live', async () => {
    const { fetchImpl } = makeStub((url) => (url.includes('good.example') ? jsonRes(200, 'ok') : { ok: false, status: 500, text: async () => 'err' }));
    const good = await dp.verifyLiveUrl('https://good.example/', fetchImpl);
    assert.strictEqual(good.live, true);
    assert.strictEqual(good.status, 200);
    const bad = await dp.verifyLiveUrl('https://bad.example/', fetchImpl);
    assert.strictEqual(bad.live, false);
    const nonsense = await dp.verifyLiveUrl('not-a-url', fetchImpl);
    assert.strictEqual(nonsense.ok, false);
  });

  await check('runSkill deploy-platforms: platforms + status without token + bad action', async () => {
    clearTokens();
    const plats = await skills.runSkill('deploy-platforms', { action: 'platforms' }, {});
    assert.strictEqual(plats.ok, true);
    assert.strictEqual(plats.platforms.length, 7);
    const st = await skills.runSkill('deploy-platforms', { action: 'status', platform: 'vercel' }, {});
    assert.strictEqual(st.ok, false);
    assert.strictEqual(st.missingToken, true);
    const bad = await skills.runSkill('deploy-platforms', { action: 'nope' }, {});
    assert.strictEqual(bad.ok, false);
    assert.ok(bad.error.includes('عمل باید'));
    const cov = skills.listSkills();
    assert.ok(cov.skills.some((s) => s.name === 'deploy-platforms' && s.status === 'wired'));
  });

  await check('cliStatus returns one entry per CLI tool', async () => {
    const clis = await dp.cliStatus();
    assert.strictEqual(clis.length, 7);
    assert.deepStrictEqual(clis.map((c) => c.tool), ['vercel', 'netlify', 'supabase', 'railway', 'fly', 'render', 'heroku']);
    for (const c of clis) assert.strictEqual(typeof c.installed, 'boolean');
  });

  // Restore env.
  for (const v of TOKEN_VARS) {
    if (SAVED_ENV[v] === undefined) delete process.env[v];
    else process.env[v] = SAVED_ENV[v];
  }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error('harness error:', err);
  process.exit(1);
});
