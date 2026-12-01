// test-v6.4-cloudflare.js — Cloudflare mastery + DM credential intake tests.
// Run: node test/test-v6.4-cloudflare.js (exit 0 = all pass).
//
// RULE (same as test-v6-skills.js): a capability counts only if its real
// path RAN. Cloudflare calls run against a stub fetch with canned
// Cloudflare-shaped answers ({success, result, errors}); the stub never
// touches the network. The approval gate is tested through runSkill:
// unapproved = proposal only (no mutating HTTP call), approved re-run =
// one execution, replay = refused, confirmed re-run = executes via
// findRecord. Credential tests use a temp SECRETS_FILE_PATH and
// synthetic values only — no real token anywhere.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const TMP = os.tmpdir();
const stamp = Date.now();
const SECRETS_PATH = path.join(TMP, `mini-hermes-cf-secrets-${stamp}.json`);
const OUT_DIR = path.join(TMP, `mini-hermes-cf-out-${stamp}`);
fs.mkdirSync(OUT_DIR, { recursive: true });

// Env BEFORE any require (dm-credentials reads STORE_FILE at load).
process.env.SECRETS_FILE_PATH = SECRETS_PATH;
process.env.CLOUDFLARE_API_TOKEN = 'fake-cf-token-123';
process.env.CLOUDFLARE_ACCOUNT_ID = 'fake-acct-456';
process.env.BROWSER_DRIVER = 'mock';

const skills = require('../skills');
const cf = require('../cloudflare');
const dm = require('../dm-credentials');
const tempApproval = require('../temp-approval');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}
const md5 = (s) => crypto.createHash('md5').update(String(s || ''), 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// Stub fetch — canned Cloudflare-shaped answers. `liveScript` is the
// script the readback returns (the "live" Worker code).
// ---------------------------------------------------------------------------
const OLD_SCRIPT = `export default { fetch() { return new Response('old'); } };`;
const NEW_CODE = `export default { fetch() { return new Response('new v2'); } };`;
const NEW_CODE2 = `export default { fetch() { return new Response('new v3'); } };`;
const BOUNDARY = '----cf-test-boundary-1';
const calls = [];
let liveScript = OLD_SCRIPT;

function jsonRes(status, body) {
  return {
    ok: status >= 200 && status < 300, status,
    headers: { get: (h) => (String(h).toLowerCase() === 'content-type' ? 'application/json' : null) },
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}
function multipartBody(script) {
  return [
    `--${BOUNDARY}`,
    'Content-Disposition: form-data; name="metadata"',
    'Content-Type: application/json',
    '',
    '{}',
    `--${BOUNDARY}`,
    'Content-Disposition: form-data; name="worker.js"; filename="worker.js"',
    'Content-Type: application/javascript+module',
    '',
    script,
    `--${BOUNDARY}--`,
    '',
  ].join('\r\n');
}
async function stubFetch(url, opts = {}) {
  const method = String(opts.method || 'GET').toUpperCase();
  const u = String(url);
  calls.push({ method, url: u });
  // GuerrillaMail (signup prepare, via temp-email module).
  if (u.includes('api.guerrillamail.com/ajax.php') && u.includes('f=get_email_address')) {
    return jsonRes(200, { email_addr: 'cf-test-99@guerrillamailblock.com', sid_token: 'fake-sid', alias: 'cf-test-99' });
  }
  // Live workers.dev URL proof.
  if (/\.workers\.dev\//.test(u)) {
    return {
      ok: true, status: 200,
      headers: { get: () => 'text/plain' },
      json: async () => { throw new Error('not json'); },
      text: async () => 'hello from worker',
    };
  }
  const m = u.match(/\/client\/v4(.*)$/);
  const p = m ? m[1] : u;
  const ok = (result) => jsonRes(200, { success: true, result });
  if (method === 'GET' && p === '/accounts/fake-acct-456/workers/scripts') {
    return ok([{ id: 'w1', created_on: '2026-01-01T00:00:00Z', modified_on: '2026-01-02T00:00:00Z' }]);
  }
  if (method === 'GET' && /^\/accounts\/fake-acct-456\/workers\/scripts\/[^/]+$/.test(p)) {
    return {
      ok: true, status: 200,
      headers: { get: (h) => (String(h).toLowerCase() === 'content-type' ? `multipart/form-data; boundary=${BOUNDARY}` : null) },
      json: async () => { throw new Error('multipart, not json'); },
      text: async () => multipartBody(liveScript),
    };
  }
  if (method === 'PUT' && /^\/accounts\/fake-acct-456\/workers\/scripts\/[^/]+$/.test(p)) {
    return ok({ id: 'w1', etag: 'etag-1', modified_on: '2026-12-02T00:00:00Z' });
  }
  if (method === 'DELETE' && /^\/accounts\/fake-acct-456\/workers\/scripts\/[^/]+$/.test(p)) {
    return ok({ id: 'w1' });
  }
  if (method === 'POST' && p.endsWith('/subdomain')) {
    return ok({ enabled: true });
  }
  if (method === 'GET' && p === '/accounts/fake-acct-456/workers/subdomain') {
    return ok({ subdomain: 'testsub' });
  }
  if (method === 'GET' && p === '/accounts/fake-acct-456/d1/database') {
    return ok([{ uuid: 'd1-uuid-1', name: 'test-db', version: 'production', num_tables: 2, file_size: 1024, created_at: '2026-01-01T00:00:00Z' }]);
  }
  if (method === 'POST' && p === '/accounts/fake-acct-456/d1/database') {
    return ok({ uuid: 'd1-uuid-2', name: 'new-db', version: 'production', created_at: '2026-12-02T00:00:00Z' });
  }
  if (method === 'POST' && p === '/accounts/fake-acct-456/d1/database/d1-uuid-1/query') {
    return ok([{ results: [{ id: 1, name: 'x' }], success: true, meta: { rows_read: 1, rows_written: 0, duration: 2 } }]);
  }
  if (method === 'GET' && p === '/accounts/fake-acct-456/storage/kv/namespaces') {
    return ok([{ id: 'kv-ns-1', title: 'test-ns' }]);
  }
  if (method === 'PUT' && /\/storage\/kv\/namespaces\/[^/]+\/values\//.test(p)) {
    return ok(null);
  }
  if (method === 'GET' && p.startsWith('/accounts/fake-acct-456/ai/models/search')) {
    return ok([{ id: '@cf/meta/llama-3-8b-instruct', name: 'Llama 3 8B', task: { name: 'Text Generation' } }]);
  }
  if (method === 'POST' && p.startsWith('/accounts/fake-acct-456/ai/run/')) {
    return ok({ response: 'ai answer' });
  }
  if (method === 'GET' && p === '/accounts/fake-acct-456/r2/buckets') {
    return ok([{ name: 'test-bucket', creation_date: '2026-01-01T00:00:00Z' }]);
  }
  if (method === 'GET' && p === '/accounts/fake-acct-456/pages/projects') {
    return ok([{ name: 'test-pages', production_branch: 'main' }]);
  }
  if (method === 'GET' && p === '/accounts/fake-acct-456/workers/scripts/test-w/secrets') {
    return ok([{ name: 'EXISTING_SECRET', type: 'secret_text' }]);
  }
  if (method === 'PATCH' && p.endsWith('/secrets-bulk')) {
    return ok({});
  }
  if (method === 'GET' && p === '/accounts/fake-acct-456/alerting/v3/destinations/webhooks') {
    return ok([{ id: 'wh-1', name: 'test-hook', type: 'generic', url: 'https://example.com/hook' }]);
  }
  if (method === 'POST' && p === '/accounts/fake-acct-456/alerting/v3/destinations/webhooks') {
    return ok({ id: 'wh-2', name: 'new-hook' });
  }
  if (method === 'GET' && p === '/accounts/fake-acct-456') {
    return ok({ id: 'fake-acct-456', name: 'test-account', type: 'standard' });
  }
  if (method === 'GET' && p === '/user/tokens/verify') {
    return ok({ id: 'tok-1', status: 'active' });
  }
  return jsonRes(404, { success: false, errors: [{ code: 7001, message: 'not found in stub' }] });
}
const ctx = { userId: 1055945969, chatId: 1, outDir: OUT_DIR, fetchImpl: stubFetch };
const mutatingCalls = () => calls.filter((c) => ['PUT', 'POST', 'PATCH', 'DELETE'].includes(c.method) && c.url.includes('api.cloudflare.com'));

async function main() {
  // 0. Coverage sanity.
  const cov = skills.listSkills();
  check('coverage 168/168/0', cov.total === 168 && cov.wired === 168 && cov.missing === 0, JSON.stringify({ total: cov.total, wired: cov.wired, missing: cov.missing }));
  check('coverage in sync with disk', skills.verifyCoverageAgainstDisk().inSync === true);

  // 1. Missing token → plain refusal, NO HTTP call.
  delete process.env.CLOUDFLARE_API_TOKEN;
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  const callsBefore = calls.length;
  const noAuth = await cf.listWorkers(stubFetch);
  check('missing token refused plainly, no HTTP call', noAuth.ok === false && noAuth.needsAuth === true && calls.length === callsBefore, JSON.stringify({ ok: noAuth.ok, calls: calls.length - callsBefore }));
  process.env.CLOUDFLARE_API_TOKEN = 'fake-cf-token-123';
  process.env.CLOUDFLARE_ACCOUNT_ID = 'fake-acct-456';

  // 2. 403 → named error with permission hint.
  const stub403 = async () => jsonRes(403, { success: false, errors: [{ code: 10001, message: 'Unauthorized' }] });
  const r403 = await cf.listWorkers(stub403);
  check('403 named error (10001 + permission hint)', r403.ok === false && /10001/.test(r403.error || '') && /دسترسی/.test(r403.error || ''), r403.error);

  // 3. Multipart extraction unit test.
  const raw = multipartBody(OLD_SCRIPT);
  const ex = cf.extractWorkerScript(raw);
  check('multipart extraction returns the script', ex.ok === true && ex.script === OLD_SCRIPT && ex.multipart === true, JSON.stringify({ ok: ex.ok, multipart: ex.multipart }));
  check('extracted md5 differs from raw-body md5', md5(ex.script) !== md5(raw), `${md5(ex.script)} vs ${md5(raw)}`);
  const rb = await cf.readWorkerCode('test-w', stubFetch);
  check('readWorkerCode extracts live script', rb.ok === true && rb.script === OLD_SCRIPT && rb.wasMultipart === true && rb.md5 === md5(OLD_SCRIPT), JSON.stringify({ ok: rb.ok, md5: rb.md5 }));

  // 4. Syntax check pass/fail with exact error + line.
  const synOk = await cf.checkWorkerSyntax(NEW_CODE);
  check('syntax check passes valid worker', synOk.ok === true && synOk.checked === true);
  const synBad = await cf.checkWorkerSyntax('export default { fetch( {');
  check('syntax check fails broken worker with line', synBad.ok === false && /خطای سینتکس/.test(synBad.error || '') && typeof synBad.line === 'number', JSON.stringify({ ok: synBad.ok, line: synBad.line }));

  // 5. Read-only dispatch paths (no approval needed).
  const workers = await skills.runSkill('cloudflare', { action: 'workers' }, ctx);
  check('dispatch workers list', workers.ok === true && workers.count === 1, JSON.stringify(workers));
  const d1 = await skills.runSkill('cloudflare', { action: 'd1_list' }, ctx);
  check('dispatch D1 list', d1.ok === true && d1.count === 1, JSON.stringify(d1));
  const kv = await skills.runSkill('cloudflare', { action: 'kv_namespaces' }, ctx);
  check('dispatch KV namespaces', kv.ok === true && kv.count === 1, JSON.stringify(kv));
  const ai = await skills.runSkill('cloudflare', { action: 'ai_models' }, ctx);
  check('dispatch AI models', ai.ok === true, JSON.stringify(ai));
  const r2 = await skills.runSkill('cloudflare', { action: 'r2_list' }, ctx);
  check('dispatch R2 buckets', r2.ok === true && r2.count === 1, JSON.stringify(r2));
  const pages = await skills.runSkill('cloudflare', { action: 'pages_list' }, ctx);
  check('dispatch Pages projects', pages.ok === true && pages.count === 1, JSON.stringify(pages));
  const wh = await skills.runSkill('cloudflare', { action: 'webhooks_list' }, ctx);
  check('dispatch webhooks list', wh.ok === true && wh.count === 1, JSON.stringify(wh));
  const sel = await skills.runSkill('cloudflare', { action: 'd1_query', name: 'd1-uuid-1', sql: 'SELECT * FROM t LIMIT 1' }, ctx);
  check('dispatch D1 SELECT runs without approval', sel.ok === true && Array.isArray(sel.results) && sel.results.length === 1, JSON.stringify(sel));
  check('isWriteSql gates writes', cf.isWriteSql('SELECT 1') === false && cf.isWriteSql('INSERT INTO t VALUES (1)') === true && cf.isWriteSql('DROP TABLE t') === true);

  // 6. Deploy gate via runSkill: proposal → no mutating call.
  const mutBefore = mutatingCalls().length;
  const prop = await skills.runSkill('cloudflare', { action: 'deploy', name: 'test-w', code: NEW_CODE }, ctx);
  check('deploy without approval returns proposal', prop.ok === true && prop.needsApproval === true && !!prop.approvalId && !!prop.executeArgs, JSON.stringify({ ok: prop.ok, needsApproval: prop.needsApproval }));
  check('proposal made NO mutating Cloudflare call', mutatingCalls().length === mutBefore, `mutating: ${mutatingCalls().length - mutBefore}`);
  check('proposal text names the worker, never the code', /test-w/.test(prop.proposalText || prop.confirmDetail || '') && !(prop.proposalText || '').includes('new v2'));

  // 7. Approved re-run executes once (PUT + subdomain POST + live fetch).
  const approved = await skills.runSkill('cloudflare', { action: 'deploy', ...prop.executeArgs, approved: true }, ctx);
  check('approved deploy runs', approved.ok === true && approved.deployed === true, JSON.stringify(approved));
  check('deploy proof: live URL verified', approved.urlVerified === true && /test-w\.testsub\.workers\.dev/.test(approved.url || ''), approved.url);
  const puts = calls.filter((c) => c.method === 'PUT' && c.url.includes('/workers/scripts/test-w'));
  check('deploy PUT happened exactly once', puts.length === 1, `puts: ${puts.length}`);

  // 8. Replay of the same approvalId is refused.
  const replay = await skills.runSkill('cloudflare', { action: 'deploy', ...prop.executeArgs, approved: true }, ctx);
  check('approval replay refused (consumed once)', replay.ok === false && /مصرف/.test(replay.error || ''), replay.error);
  check('replay made no second PUT', calls.filter((c) => c.method === 'PUT' && c.url.includes('/workers/scripts/test-w')).length === 1);

  // 9. Confirmed re-run (flat text + confirmed:true) executes via findRecord.
  const prop2 = await skills.runSkill('cloudflare', { action: 'deploy', name: 'test-w2', code: NEW_CODE2 }, ctx);
  check('second deploy proposal', prop2.ok === true && prop2.needsApproval === true);
  const conf = await skills.runSkill('cloudflare', { action: 'deploy', name: 'test-w2', code: NEW_CODE2, confirmed: true }, ctx);
  check('confirmed re-run executes via findRecord', conf.ok === true && conf.deployed === true, JSON.stringify(conf));

  // 10. Byte-identical redeploy is refused as unchanged (no PUT).
  const putsBefore = calls.filter((c) => c.method === 'PUT').length;
  const prop3 = await skills.runSkill('cloudflare', { action: 'deploy', name: 'test-w', code: OLD_SCRIPT }, ctx);
  check('identical-code proposal', prop3.ok === true && prop3.needsApproval === true);
  const same = await skills.runSkill('cloudflare', { action: 'deploy', ...prop3.executeArgs, approved: true }, ctx);
  check('identical redeploy refused as unchanged', same.ok === true && same.unchanged === true && !same.deployed, JSON.stringify(same));
  check('identical redeploy made no PUT', calls.filter((c) => c.method === 'PUT').length === putsBefore);

  // 11. D1 write is gated (proposal, no query POST).
  const qBefore = calls.filter((c) => c.method === 'POST' && c.url.includes('/d1/database/d1-uuid-1/query')).length;
  const wprop = await skills.runSkill('cloudflare', { action: 'd1_query', name: 'd1-uuid-1', sql: 'INSERT INTO t (id) VALUES (2)' }, ctx);
  check('D1 write without approval returns proposal', wprop.ok === true && wprop.needsApproval === true, JSON.stringify({ ok: wprop.ok, needsApproval: wprop.needsApproval }));
  check('D1 write proposal made no query POST', calls.filter((c) => c.method === 'POST' && c.url.includes('/d1/database/d1-uuid-1/query')).length === qBefore);

  // 12. KV put is gated, then executes on approval.
  const kvProp = await skills.runSkill('cloudflare', { action: 'kv_put', name: 'kv-ns-1', key: 'k1', value: 'v1' }, ctx);
  check('KV put without approval returns proposal', kvProp.ok === true && kvProp.needsApproval === true);
  const kvDone = await skills.runSkill('cloudflare', { action: 'kv_put', ...kvProp.executeArgs, approved: true }, ctx);
  check('approved KV put runs', kvDone.ok === true, JSON.stringify(kvDone));

  // 13. Signup prepare via stubbed GuerrillaMail (gated, then approved).
  const sProp = await skills.runSkill('cloudflare', { action: 'signup' }, ctx);
  check('signup without approval returns proposal', sProp.ok === true && sProp.needsApproval === true);
  const sDone = await skills.runSkill('cloudflare', { action: 'signup', ...sProp.executeArgs, approved: true }, ctx);
  check('approved signup holds a temp inbox', sDone.ok === true && /guerrillamailblock\.com/.test(sDone.address || ''), JSON.stringify(sDone));

  // 14. Login refuses without a password from the secure channel.
  const loginNoPw = await cf.loginWithPassword('owner@example.com', '');
  check('login without password refused plainly', loginNoPw.ok === false && /رمز/.test(loginNoPw.error || ''), loginNoPw.error);
  const loginDispatch = await skills.runSkill('cloudflare', { action: 'login', name: 'owner@example.com' }, ctx);
  check('dispatch login without a DM password label refused', loginDispatch.ok === false && /addkey/.test(loginDispatch.error || ''), loginDispatch.error);

  // 15. Diagnose: 403 code maps to the permission hint.
  const diag = cf.diagnoseCfError(403, [{ code: 10001, message: 'Unauthorized' }]);
  check('diagnose 10001 names the fix', /10001/.test(diag.error) && /Workers Scripts:Edit/.test(diag.error), diag.error);

  // -------------------------------------------------------------------------
  // DM credential intake (temp SECRETS_FILE_PATH, synthetic values only).
  // -------------------------------------------------------------------------
  const SYNTH = 'SYNTH-VALUE-9f3a7b';
  const SYNTH_LABEL = 'test-label-xyz';
  const begun = dm.beginIntake(1055945969, SYNTH_LABEL);
  check('beginIntake prompts for the value', begun.ok === true && /test-label-xyz/.test(begun.prompt || '') && !begun.prompt.includes(SYNTH));
  check('pendingIntake round-trips', dm.pendingIntake(1055945969) && dm.pendingIntake(1055945969).label === SYNTH_LABEL);
  const propStore = dm.proposeStore({ userId: 1055945969, label: SYNTH_LABEL, value: SYNTH, kind: 'token', isPrivate: true, isAllowed: true });
  check('proposeStore holds, writes nothing yet', propStore.ok === true && propStore.needsConfirm === true && !fs.existsSync(SECRETS_PATH), JSON.stringify({ ok: propStore.ok, fileExists: fs.existsSync(SECRETS_PATH) }));
  const done = dm.confirmStore({ userId: 1055945969, label: SYNTH_LABEL });
  check('confirmStore writes durably, label-only note', done.ok === true && done.stored === 'durable' && /test-label-xyz/.test(done.note || '') && !(done.note || '').includes(SYNTH), done.note);
  check('secrets file exists and is 0600', fs.existsSync(SECRETS_PATH) && (fs.statSync(SECRETS_PATH).mode & 0o777) === 0o600, `mode: ${(fs.statSync(SECRETS_PATH).mode & 0o777).toString(8)}`);
  const got = dm.getSecret(SYNTH_LABEL);
  check('stored value reads back', got.ok === true && got.value === SYNTH);
  const labelsRes = dm.listLabels();
  const labels = labelsRes.labels || [];
  check('listLabels returns labels only (no values)', labelsRes.ok === true && Array.isArray(labels) && labels.includes(SYNTH_LABEL) && !JSON.stringify(labels).includes(SYNTH));
  const groupRefused = dm.proposeStore({ userId: 1055945969, label: 'group-label', value: SYNTH, kind: 'token', isPrivate: false, isAllowed: true });
  check('group credential refused', groupRefused.ok === false && groupRefused.refused === 'group', JSON.stringify(groupRefused));
  check('group refusal did not store', dm.getSecret('group-label').ok === false);

  // Password kind: never on disk, one read, then gone.
  const PW = 'SYNTH-PW-5d2e8a';
  const pwProp = dm.proposeStore({ userId: 1055945969, label: 'cf-password', value: PW, kind: 'password', isPrivate: true, isAllowed: true });
  check('password propose ok', pwProp.ok === true);
  const pwDone = dm.confirmStore({ userId: 1055945969, label: 'cf-password' });
  check('password confirm is transient, not durable', pwDone.ok === true && pwDone.stored === 'transient', JSON.stringify(pwDone));
  check('password never written to disk', !fs.readFileSync(SECRETS_PATH, 'utf8').includes(PW) && !fs.readFileSync(SECRETS_PATH, 'utf8').includes('cf-password'));
  const pwRead1 = dm.takePassword('cf-password');
  check('password reads once', pwRead1.ok === true && pwRead1.value === PW);
  const pwRead2 = dm.takePassword('cf-password');
  check('password gone after one read', pwRead2.ok === false);

  // Cancel intake + gated delete through the dispatcher.
  dm.beginIntake(1055945969, 'cancel-me');
  const cancelled = dm.cancelIntake(1055945969);
  check('cancelIntake clears the intake', cancelled.ok === true && dm.pendingIntake(1055945969) === null);
  const delProp = await skills.runSkill('dm-credentials', { action: 'delete', label: SYNTH_LABEL }, ctx);
  check('dm-credentials delete without approval returns proposal', delProp.ok === true && delProp.needsApproval === true, JSON.stringify({ ok: delProp.ok, needsApproval: delProp.needsApproval }));
  const delDone = await skills.runSkill('dm-credentials', { action: 'delete', ...delProp.executeArgs, approved: true }, ctx);
  check('approved delete removes the label', delDone.ok === true && !(dm.listLabels().labels || []).includes(SYNTH_LABEL), JSON.stringify(delDone));
  const getMissing = dm.getSecret('no-such-label');
  check('getSecret for a missing label refuses', getMissing.ok === false);

  // 16. secrets_put never leaks the value in its result.
  const secVal = 'SYNTH-WORKER-SECRET-71c4';
  dm.proposeStore({ userId: 1055945969, label: 'worker-secret-label', value: secVal, kind: 'token', isPrivate: true, isAllowed: true });
  dm.confirmStore({ userId: 1055945969, label: 'worker-secret-label' });
  const secProp = await skills.runSkill('cloudflare', { action: 'secrets_put', name: 'test-w', secretName: 'MY_SECRET', secretLabel: 'worker-secret-label' }, ctx);
  check('secrets_put without approval returns proposal', secProp.ok === true && secProp.needsApproval === true);
  const secDone = await skills.runSkill('cloudflare', { action: 'secrets_put', ...secProp.executeArgs, approved: true }, ctx);
  check('approved secrets_put runs', secDone.ok === true && secDone.secret === 'MY_SECRET', JSON.stringify(secDone));
  check('secrets_put result never contains the value', !JSON.stringify(secDone).includes(secVal));
  check('secrets_put used PATCH secrets-bulk', calls.some((c) => c.method === 'PATCH' && c.url.includes('/secrets-bulk')));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? ` — FAILED: ${failed.map((f) => f.name).join('; ')}` : ''}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error('TEST CRASH:', err && err.stack ? err.stack : err);
  process.exit(1);
});
