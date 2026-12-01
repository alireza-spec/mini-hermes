// test-temp-tools.js — Mini-Hermes v6.4 TEMP-EMAIL + TEMP-NUMBER tests.
// Run: node test/test-temp-tools.js (exit 0 = all pass).
//
// RULE (user order 2026-12-02 00:08): nothing here fakes a pass. Every
// check runs the REAL module path against a stub fetch with canned
// answers shaped like the real APIs, and asserts the HONESTY contract:
// a success carries `evidence` (what ran, what status, what was
// checked); a failure returns { ok:false } naming the exact step and
// never claims the work was done; a cancelled wait returns
// { cancelled:true } with the polls already done; a paid purchase
// without an explicit confirmation refuses and spends nothing.
'use strict';

const tempEmail = require('../temp-email');
const tempNumber = require('../temp-number');
const skills = require('../skills');

delete process.env.SMS_ACTIVATE_API_KEY;
delete process.env.FIVESIM_API_KEY;
delete process.env.QUACKR_API_KEY;

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) { pass += 1; console.log(`PASS ${name}`); }
  else { fail += 1; console.log(`FAIL ${name}${extra ? ' — ' + extra : ''}`); }
}

// Stub fetch: canned answers shaped like the real providers.
function stubFetchFactory(opts) {
  let guerrillaPolls = 0;
  let fpnPolls = 0;
  const failGuerrilla = !!(opts && opts.failGuerrilla);
  const routes = [
    // GuerrillaMail create
    [/get_email_address/, () => failGuerrilla
      ? { status: 500, body: 'error' }
      : { status: 200, body: JSON.stringify({ email_addr: 'test123@guerrillamailblock.com', alias: 'test+abc', sid_token: 'tok-1' }) }],
    // GuerrillaMail check_email: baseline 1 old message, then a new one
    [/check_email/, () => {
      guerrillaPolls += 1;
      const list = guerrillaPolls === 1
        ? [{ mail_id: '1', mail_from: 'old@x.com', mail_subject: 'old', mail_date: '2026-12-02', mail_read: 1 }]
        : [
          { mail_id: '1', mail_from: 'old@x.com', mail_subject: 'old', mail_date: '2026-12-02', mail_read: 1 },
          { mail_id: '2', mail_from: 'noreply@service.com', mail_subject: 'Your code', mail_date: '2026-12-02', mail_read: 0 },
        ];
      return { status: 200, body: JSON.stringify({ list }) };
    }],
    // GuerrillaMail fetch_email id=2
    [/fetch_email/, () => ({ status: 200, body: JSON.stringify({ mail_from: 'noreply@service.com', mail_subject: 'Your code', mail_date: '2026-12-02', mail_body: 'Your verification code is 482913. Do not share it.' }) })],
    // mail.tm domains
    [/api\.mail\.tm\/domains/, () => ({ status: 200, body: JSON.stringify({ 'hydra:member': [{ domain: 'euploading.com', isActive: true }] }) })],
    // mail.tm accounts -> created, but token fails (proves the guard)
    [/api\.mail\.tm\/accounts/, () => ({ status: 201, body: JSON.stringify({ '@id': '/accounts/1', address: 'mh1@euploading.com' }) })],
    [/api\.mail\.tm\/token/, () => ({ status: 401, body: JSON.stringify({ message: 'bad credentials' }) })],
    // 1secmail: unreachable
    [/1secmail\.com/, () => { throw new Error('fetch failed'); }],
    // freephonenum list page
    [/freephonenum\.com\/receive-sms$/, () => ({ status: 200, body: '<html><body><a href="/be/receive-sms/460210041">BE</a><a href="/us/receive-sms/2015550142">US</a><a href="/be/receive-sms/460210041">BE dup</a></body></html>' })],
    // freephonenum inbox page: two messages, one with a code
    [/freephonenum\.com\/be\/receive-sms\/460210041/, () => ({ status: 200, body: '<html><body><div>Sender +90000000**** 验证码为188395 please enter it</div><div>F Facebook 3**** &lt;#&gt; Use 177425 as your login code for Yubo. (Account Kit by Facebook) dwa4yI</div></body></html>' })],
    [/freephonenum\.com\/us\/receive-sms\/2015550142/, () => ({ status: 200, body: '<html><body><div>No messages yet</div></body></html>' })],
    // paid balance endpoints (only reached WITH a key; tests below set one)
    [/sms-activate.*getBalance/, () => ({ status: 200, body: 'ACCESS_BALANCE:12.34' })],
    [/5sim\.net\/v1\/user\/profile/, () => ({ status: 200, body: JSON.stringify({ balance: 5.5 }) })],
    [/quackr\.io\/stubs.*getBalance/, () => ({ status: 200, body: 'ACCESS_BALANCE:0.00' })],
  ];
  const fetchImpl = async (url) => {
    for (const [re, fn] of routes) {
      if (re.test(String(url))) {
        const r = fn();
        return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => r.body };
      }
    }
    return { ok: false, status: 404, text: async () => 'not found' };
  };
  return { fetchImpl, counters: () => ({ guerrillaPolls, fpnPolls }), resetGuerrillaPolls: () => { guerrillaPolls = 0; } };
}

(async () => {
  const stub = stubFetchFactory();
  const fetchImpl = stub.fetchImpl;

  // --- temp-email: code extraction ---
  check('extractCode finds 6-digit code', tempEmail.extractCode('Your code is 482913. Do not share.') === '482913');
  check('extractCode returns null without digits', tempEmail.extractCode('hello world') === null);
  check('extractCode prefers longest run', tempEmail.extractCode('ref 12 and code 987654') === '987654');

  // --- temp-email: GuerrillaMail create (stub) — success WITH evidence ---
  const created = await tempEmail.createEmail({ provider: 'guerrillamail' }, fetchImpl);
  check('guerrilla create ok', created.ok === true, JSON.stringify(created).slice(0, 200));
  check('guerrilla create returns real address', created.address === 'test123@guerrillamailblock.com');
  check('guerrilla create carries evidence', !!created.evidence && /get_email_address/.test(created.evidence.detail) && /200/.test(created.evidence.detail));

  // --- temp-email: mail.tm create fails honestly when token fails ---
  // (failGuerrilla stub: the fallback providers fail too, so the
  // mail.tm guard is what the test proves — no address is claimed.)
  const { fetchImpl: failFetch } = stubFetchFactory({ failGuerrilla: true });
  const mt = await tempEmail.createEmail({ provider: 'mail.tm' }, failFetch);
  check('mail.tm create does NOT claim success when token fails', mt.ok === false && !mt.address, JSON.stringify(mt).slice(0, 300));
  check('mail.tm failure names the token step', /توکن/.test(mt.error || ''));

  // --- temp-email: 1secmail unreachable -> honest failure ---
  const sec = await tempEmail.createEmail({ provider: '1secmail' }, failFetch);
  check('1secmail failure is honest, no address claimed', sec.ok === false && !sec.address);

  // --- temp-email: listInbox on the created session ---
  const inbox = await tempEmail.listInbox('test123@guerrillamailblock.com', fetchImpl);
  check('listInbox ok with evidence', inbox.ok === true && !!inbox.evidence && inbox.count >= 1);

  // --- temp-email: readMessage returns body + code ---
  const read = await tempEmail.readMessage('test123@guerrillamailblock.com', '2', fetchImpl);
  check('readMessage returns code from real body', read.ok === true && read.code === '482913', JSON.stringify(read).slice(0, 200));

  // --- temp-email: pollInbox finds ONLY the new message ---
  // (reset the stub's poll counter: the listInbox check above already
  // consumed the "new message" state once.)
  stub.resetGuerrillaPolls();
  const poll = await tempEmail.pollInbox('test123@guerrillamailblock.com', { maxWaitMs: 6000, intervalMs: 5000 }, fetchImpl);
  check('pollInbox finds exactly 1 NEW message', poll.ok === true && poll.found === 1, JSON.stringify(poll).slice(0, 300));
  check('pollInbox new message has the code', poll.messages && poll.messages[0] && poll.messages[0].code === '482913');
  check('pollInbox carries poll evidence', !!poll.evidence && /poll/.test(poll.evidence.detail));

  // --- temp-email: waitForCode timeout is an honest failure ---
  const wc = await tempEmail.waitForCode('test123@guerrillamailblock.com', { maxWaitMs: 6000, intervalMs: 5000 }, fetchImpl);
  check('waitForCode timeout says so with polls', wc.ok === false && typeof wc.polls === 'number' && /ثانیه/.test(wc.error || ''), JSON.stringify(wc).slice(0, 200));

  // --- temp-email: cancelled wait reports cancelled:true ---
  let stopAfterFirst = false;
  const cancelled = await tempEmail.pollInbox('test123@guerrillamailblock.com', {
    maxWaitMs: 30000, intervalMs: 5000,
    hooks: { onProgress: () => { stopAfterFirst = true; }, shouldStop: () => stopAfterFirst },
  }, fetchImpl);
  check('cancelled poll reports cancelled:true, not success', cancelled.ok === false && cancelled.cancelled === true && typeof cancelled.polls === 'number', JSON.stringify(cancelled).slice(0, 200));

  // --- temp-email: forwardText built only from a read message ---
  const fwd = tempEmail.forwardText({ from: 'noreply@service.com', subject: 'Your code', date: '2026-12-02', code: '482913', body: 'Your verification code is 482913.' });
  check('forwardText contains sender + code', fwd.includes('noreply@service.com') && fwd.includes('482913'));

  // --- temp-number: freephonenum list (stub) ---
  const list = await tempNumber.listNumbers('freephonenum.com', fetchImpl);
  check('fpn list ok, deduped', list.ok === true && list.count === 2, JSON.stringify(list).slice(0, 200));
  check('fpn list numbers are real +numbers', list.numbers.every((n) => /^\+\d+$/.test(n.number)));
  check('fpn list carries evidence', !!list.evidence && /200/.test(list.evidence.detail));
  check('fpn list carries public warning once', typeof list.publicWarning === 'string' && list.publicWarning.length > 10);

  // --- temp-number: freephonenum inbox parses real messages + codes ---
  const fpnInbox = await tempNumber.getInbox('freephonenum.com', '+460210041', fetchImpl);
  check('fpn inbox ok with messages', fpnInbox.ok === true && fpnInbox.count >= 1, JSON.stringify(fpnInbox).slice(0, 300));
  check('fpn inbox extracts a code', fpnInbox.messages.some((m) => m.code === '188395' || m.code === '177425'));

  // --- temp-number: waitForSmsCode timeout is honest ---
  const w = await tempNumber.waitForSmsCode('freephonenum.com', '+2015550142', { maxWaitMs: 11000, intervalMs: 10000 }, fetchImpl);
  check('sms wait timeout says so with polls', w.ok === false && typeof w.polls === 'number' && /ثانیه/.test(w.error || ''), JSON.stringify(w).slice(0, 200));

  // --- temp-number: cancelled sms wait reports cancelled:true ---
  let smsStop = false;
  const smsCancelled = await tempNumber.waitForSmsCode('freephonenum.com', '+2015550142', {
    maxWaitMs: 30000, intervalMs: 10000,
    hooks: { onProgress: () => { smsStop = true; }, shouldStop: () => smsStop },
  }, fetchImpl);
  check('cancelled sms wait reports cancelled:true', smsCancelled.ok === false && smsCancelled.cancelled === true, JSON.stringify(smsCancelled).slice(0, 200));

  // --- temp-number: paid balance without key refuses honestly ---
  const balNoKey = await tempNumber.paidBalance('sms-activate', fetchImpl);
  check('paid balance without key: needsKey, no spend', balNoKey.ok === false && balNoKey.needsKey === true);
  const bal5NoKey = await tempNumber.paidBalance('5sim', fetchImpl);
  check('5sim balance without key: needsKey', bal5NoKey.ok === false && bal5NoKey.needsKey === true);

  // --- temp-number: paid balance WITH a (fake) key reads the stub ---
  process.env.SMS_ACTIVATE_API_KEY = 'fake-key';
  const bal = await tempNumber.paidBalance('sms-activate', fetchImpl);
  check('paid balance with key returns real balance', bal.ok === true && bal.balance === 12.34, JSON.stringify(bal).slice(0, 200));
  delete process.env.SMS_ACTIVATE_API_KEY;

  // --- temp-number: paid purchase NEVER spends without confirmation ---
  process.env.SMS_ACTIVATE_API_KEY = 'fake-key';
  const buy = await tempNumber.paidGetNumber('sms-activate', { confirmSpend: false }, fetchImpl);
  check('paid purchase without confirmSpend refuses', buy.ok === false && buy.needsConfirmation === true);
  delete process.env.SMS_ACTIVATE_API_KEY;

  // --- skills.js wiring ---
  const listed = skills.listSkills();
  check('listSkills total matches wired, missing 0', listed.total > 0 && listed.wired === listed.total && listed.missing === 0, `total=${listed.total} wired=${listed.wired} missing=${listed.missing}`);
  const sync = skills.verifyCoverageAgainstDisk();
  // Scoped to this section: sibling workers add skill files
  // concurrently, so GLOBAL inSync can flap while their wiring
  // lands. What this test owns: temp-email + temp-numbers exist as
  // files AND as wired COVERAGE entries.
  const myNames = skills.skillNames();
  check('temp-email + temp-numbers in sync (file + wired entry)', sync.files.includes('temp-email') && sync.files.includes('temp-numbers') && myNames.includes('temp-email') && myNames.includes('temp-numbers') && !sync.extraEntries.includes('temp-email') && !sync.extraEntries.includes('temp-numbers'));
  if (!sync.inSync) console.log(`INFO global coverage currently out of sync (not this section): missing=${JSON.stringify(sync.missingEntries)} extra=${JSON.stringify(sync.extraEntries)}`);

  const rList = await skills.runSkill('temp-email', { action: 'list' }, {});
  check('runSkill temp-email list works', rList.ok === true && Array.isArray(rList.sessions));
  const rBal = await skills.runSkill('temp-numbers', { action: 'balance', provider: 'sms-activate' }, {});
  check('runSkill temp-numbers balance without key refuses honestly', rBal.ok === false && rBal.needsKey === true);
  const rBuy = await skills.runSkill('temp-numbers', { action: 'get', provider: 'sms-activate' }, {});
  check('runSkill temp-numbers get never spends', rBuy.ok === false && rBuy.needsConfirmation === true);
  // --- approval gate: temp-email `new` proposes first, creates nothing ---
  const prop = await skills.runSkill('temp-email', { action: 'new', provider: 'guerrillamail' }, { fetchImpl });
  check('runSkill temp-email new without approval proposes, creates nothing', prop.ok === true && prop.needsApproval === true && !!prop.approvalId && !prop.address, JSON.stringify(prop).slice(0, 300));
  check('proposal carries card text + executeArgs', typeof prop.proposalText === 'string' && prop.proposalText.length > 10 && prop.executeArgs && prop.executeArgs.action === 'new' && prop.expiresInSec === 300);
  const rNew = await skills.runSkill('temp-email', { action: 'new', provider: 'guerrillamail', approved: true, approvalId: prop.approvalId }, { fetchImpl });
  check('runSkill temp-email new with approval creates for real', rNew.ok === true && !!rNew.address && rNew.approvalConsumed === true, JSON.stringify(rNew).slice(0, 200));
  const replay = await skills.runSkill('temp-email', { action: 'new', provider: 'guerrillamail', approved: true, approvalId: prop.approvalId }, { fetchImpl });
  check('replayed approval is refused (single-use)', replay.ok === false && /مصرف/.test(replay.error || ''), JSON.stringify(replay).slice(0, 200));
  const wrongUser = await skills.runSkill('temp-email', { action: 'new', provider: 'guerrillamail', approved: true, approvalId: (await skills.runSkill('temp-email', { action: 'new' }, { fetchImpl })).approvalId }, { fetchImpl, userId: 999 });
  check('approval from another user is refused', wrongUser.ok === false && /مال تو نیست/.test(wrongUser.error || ''), JSON.stringify(wrongUser).slice(0, 200));

  // --- approval gate: expired approval refused (module-level) ---
  const tempApproval = require('../temp-approval');
  const exp = tempApproval.propose('temp-email-create', 0, { provider: 'guerrillamail' }, { expiresInMs: 1 });
  await new Promise((r) => setTimeout(r, 10));
  const expRun = await tempApproval.executeApproved('temp-email-create', exp.approvalId, 0, async () => ({ ok: true }));
  check('expired approval is refused', expRun.ok === false && /گذشت/.test(expRun.error || ''));
  const unkRun = await tempApproval.executeApproved('temp-email-create', 'a-does-not-exist', 0, async () => ({ ok: true }));
  check('unknown approvalId is refused', unkRun.ok === false && /پیدا نشد/.test(unkRun.error || ''));
  check('isReadOnlyAction: check/read/wait/balance need no approval', tempApproval.isReadOnlyAction('check') && tempApproval.isReadOnlyAction('read') && tempApproval.isReadOnlyAction('wait') && tempApproval.isReadOnlyAction('balance') && !tempApproval.isReadOnlyAction('new') && !tempApproval.isReadOnlyAction('use'));

  // --- approval gate: temp-email `use` proposes, then releases a VERIFIED code ---
  const useProp = await skills.runSkill('temp-email', { action: 'use', address: 'test123@guerrillamailblock.com', purpose: 'ثبت‌نام تست' }, { fetchImpl });
  check('runSkill temp-email use without approval proposes', useProp.ok === true && useProp.needsApproval === true && useProp.kind === 'temp-email-use');
  const useRun = await skills.runSkill('temp-email', { action: 'use', address: 'test123@guerrillamailblock.com', purpose: 'ثبت‌نام تست', approved: true, approvalId: useProp.approvalId }, { fetchImpl });
  check('runSkill temp-email use with approval releases verified code', useRun.ok === true && useRun.approvedForUse && useRun.approvedForUse.code === '482913' && useRun.approvalConsumed === true, JSON.stringify(useRun).slice(0, 300));

  // --- approval gate: temp-numbers `use` proposes, then releases a VERIFIED code ---
  const numUseProp = await skills.runSkill('temp-numbers', { action: 'use', site: 'freephonenum.com', number: '+460210041', purpose: 'ثبت‌نام تست' }, { fetchImpl });
  check('runSkill temp-numbers use without approval proposes', numUseProp.ok === true && numUseProp.needsApproval === true && numUseProp.kind === 'temp-number-use');
  const numUseRun = await skills.runSkill('temp-numbers', { action: 'use', site: 'freephonenum.com', number: '+460210041', purpose: 'ثبت‌نام تست', approved: true, approvalId: numUseProp.approvalId }, { fetchImpl });
  check('runSkill temp-numbers use with approval releases verified code', numUseRun.ok === true && numUseRun.approvedForUse && (numUseRun.approvedForUse.code === '188395' || numUseRun.approvedForUse.code === '177425') && numUseRun.approvalConsumed === true, JSON.stringify(numUseRun).slice(0, 300));

  // --- approval gate: buy machinery exists but spends nothing ---
  const buyProp = tempApproval.propose('temp-number-buy', 0, { provider: 'sms-activate', service: 'telegram', country: 'US', maxPrice: 0.5 });
  check('buy proposal exists at module level', buyProp.ok === true && buyProp.needsApproval === true && buyProp.kind === 'temp-number-buy');
  const buyRun = await tempApproval.executeApproved('temp-number-buy', buyProp.approvalId, 0, async () => tempNumber.paidGetNumber('sms-activate', { confirmSpend: true, maxPrice: 0.5 }, fetchImpl));
  check('approved buy still spends nothing (flow not connected)', buyRun.ok === false && buyRun.approvalConsumed === true, JSON.stringify(buyRun).slice(0, 200));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error('TEST CRASH:', err); process.exit(1); });
