// test-v6.3-parity.js — Mini-Hermes v6.3 SILCO-PARITY verification.
//
// Runs the 9 new parity skills + the 2 rewired skills + the
// already-there capabilities the parity table claims, with stubbed
// fetch/AI and temp store files (nothing touches the real
// *.local.json stores, the network, or Gemini). Exit 0 = all pass.
//
//   node test/test-v6.3-parity.js
//
// Stubs: fetch answers DuckDuckGo HTML, OpenAlex JSON, Open-Meteo
// geocoding + forecast; the Persian paper lanes run through the
// repo's own browser mock (BROWSER_DRIVER=mock + the test flag) and
// fail honestly, which is the expected path here. The AI stub
// answers in the exact formats the modules parse; a second AI stub
// fails, to exercise the honest fallbacks.
'use strict';

// Stores go to /tmp BEFORE any require (modules read env at load).
process.env.MINI_HERMES_TEST_MOCKS = '1';
process.env.BROWSER_DRIVER = 'mock';
process.env.GOALS_FILE = '/tmp/parity-test-goals.json';
process.env.HEALTH_FILE = '/tmp/parity-test-health.json';
process.env.CONTACTS_FILE = '/tmp/parity-test-contacts.json';
process.env.CALENDAR_FILE = '/tmp/parity-test-calendar.json';
process.env.MEMORY_FILE_PATH = '/tmp/parity-test-memory.json';
process.env.SCHEDULES_FILE = '/tmp/parity-test-schedules.json';
delete process.env.GMAIL_ACCESS_TOKEN;
delete process.env.GOOGLE_DRIVE_TOKEN;

const fs = require('node:fs');
const path = require('node:path');

const OUT_DIR = '/tmp/parity-test-out';
fs.mkdirSync(OUT_DIR, { recursive: true });
for (const f of ['goals', 'health', 'contacts', 'calendar', 'memory', 'schedules']) {
  try { fs.unlinkSync(`/tmp/parity-test-${f}.json`); } catch { /* fresh */ }
}

const skills = require('../skills');
const browse = require('../browse');
const docs = require('../docs');
const audio = require('../audio');
const email = require('../email');
const work = require('../work');
const approval = require('../approval');
const { Scheduler } = require('../schedule');

let pass = 0;
let fail = 0;
const failures = [];
function check(name, cond, extra) {
  if (cond) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; failures.push(name); console.log(`  FAIL - ${name}${extra ? ` :: ${extra}` : ''}`); }
}

// --- Stub fetch ----------------------------------------------------------
function ddgHtml(url) {
  const q = decodeURIComponent(((String(url).split('q=')[1] || '').split('&')[0] || 'x'));
  return '<html><body>'
    + `<a class="result__a" href="https://example.com/a?q=${encodeURIComponent(q)}">Result for ${q} A</a>`
    + `<a class="result__snippet">Snippet A about ${q}</a>`
    + '<a class="result__a" href="https://example.com/b">Result B</a>'
    + '<a class="result__snippet">Snippet B</a></body></html>';
}
function stubFetch(url) {
  const u = String(url);
  const okRes = (text) => ({ ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) });
  const failRes = (status) => ({ ok: false, status, text: async () => '', json: async () => ({}) });
  if (u.includes('duckduckgo.com')) return Promise.resolve(okRes(ddgHtml(u)));
  if (u.includes('bing.com')) return Promise.resolve(failRes(404));
  if (u.includes('api.torob.com')) {
    return Promise.resolve(okRes(JSON.stringify({
      count: 2,
      results: [
        { name1: 'گوشی تست X', name2: '', price: 50000000, price_text: '۵۰٬۰۰۰٬۰۰۰ تومان', shop_text: 'فروشگاه تست یک', stock_status: 'available', web_client_absolute_url: 'https://torob.com/p/1', image_url: '' },
        { name1: 'گوشی تست X مدل دوم', name2: '', price: 45000000, price_text: '۴۵٬۰۰۰٬۰۰۰ تومان', shop_text: 'فروشگاه تست دو', stock_status: 'available', web_client_absolute_url: 'https://torob.com/p/2', image_url: '' },
      ],
    })));
  }
  if (u.includes('api.openalex.org')) {
    return Promise.resolve(okRes(JSON.stringify({ results: [{ title: 'Test Paper on X', authorships: [{ author: { display_name: 'A. Tester' } }], publication_year: 2025, primary_location: { source: { display_name: 'Test Journal' } }, doi: 'https://doi.org/10.1234/test', id: 'https://openalex.org/W1', open_access: { is_oa: true }, cited_by_count: 3 }] })));
  }
  if (u.includes('export.arxiv.org')) return Promise.resolve(okRes('<feed xmlns="http://www.w3.org/2005/Atom"></feed>'));
  if (u.includes('geocoding-api.open-meteo.com')) {
    return Promise.resolve(okRes(JSON.stringify({ results: [{ latitude: 35.7, longitude: 51.4, name: 'Tehran', country: 'Iran' }] })));
  }
  if (u.includes('api.open-meteo.com')) {
    if (u.includes('current=')) {
      return Promise.resolve(okRes(JSON.stringify({ current: { temperature_2m: 22, relative_humidity_2m: 40, weather_code: 0, wind_speed_10m: 10, time: '2026-12-01T12:00' } })));
    }
    return Promise.resolve(okRes(JSON.stringify({ daily: { time: ['2026-12-01', '2026-12-02'], temperature_2m_max: [22, 23], temperature_2m_min: [10, 11], precipitation_probability_max: [0, 10], weather_code: [0, 1] } })));
  }
  return Promise.resolve(failRes(404));
}

// --- Stub AI -------------------------------------------------------------
async function aiOk(msgs) {
  const prompt = String((msgs[0] && msgs[0].content) || '');
  if (prompt.includes('صورت‌جلسه')) {
    return { ok: true, model: 'stub-flash', text: 'DECISION: انتشار نسخه‌ی تازه تایید شد.\nACTION: انتشار نسخه | OWNER: علیرضا | DUE: 2026-12-05\nACTION: نوشتن خبر انتشار | OWNER: نامشخص | DUE: نامشخص' };
  }
  if (prompt.includes('موضوع تحقیق')) {
    return { ok: true, model: 'stub-flash', text: 'خلاصه: موضوع مهم است [1] و مقاله‌ی تازه‌ای هم دارد [2].\nناشناخته‌ها: در منابع پیدا نشد.' };
  }
  if (prompt.includes('تماس تلفنی')) {
    return { ok: true, model: 'stub-flash', text: 'سلام، وقت بخیر. من علیرضا احمدی هستم. درباره‌ی موضوعم زنگ زده‌ام. سوال‌ها: ۱. لطفاً راهنمایی کنید. یادداشت: نام پاسخ‌دهنده را بنویس.' };
  }
  return { ok: true, model: 'stub-flash', text: 'جواب آزمایشی.' };
}
async function aiFail() { return { ok: false, error: 'no key (stub)' }; }
let aiCalls = 0;
async function aiCounting(...args) { aiCalls++; return aiOk(...args); }

const CTX = { userId: 999001, chatId: 999001, outDir: OUT_DIR, fetchImpl: stubFetch, ai: aiOk };
const CTX_NOAI = { ...CTX, ai: aiFail };

async function main() {
  console.log('== v6.3 parity: coverage ==');
  const list = skills.listSkills();
  check('coverage total == wired, missing 0, total >= 151 (siblings may add more)', list.total === list.wired && list.missing === 0 && list.total >= 151, `got total=${list.total} wired=${list.wired} missing=${list.missing}`);
  const disk = skills.verifyCoverageAgainstDisk();
  const siblings = ['subscription-management', 'v2ray-configs', 'vpn-proxy'];
  check('my 9 skills are all wired (not in missingEntries)',
    !['call-preparation', 'contacts-list', 'deep-research', 'financial-planning', 'goals-tracking', 'health-review', 'knowledge-organization', 'meeting-follow-up', 'payment-preparation'].some((n) => disk.missingEntries.includes(n)),
    JSON.stringify(disk.missingEntries));
  check('any unwired files are only sibling workers’ files',
    disk.missingEntries.every((n) => siblings.includes(n)),
    JSON.stringify(disk.missingEntries));
  check('no extra coverage entries', disk.extraEntries.length === 0, JSON.stringify(disk.extraEntries));

  console.log('== goals-tracking (PORTED) ==');
  let r = await skills.runSkill('goals-tracking', { action: 'add', title: 'خواندن ۱۰ کتاب', target: 10, unit: 'کتاب' }, CTX);
  check('goal add ok, percent 0', r.ok && r.goal && r.goal.percent === 0, JSON.stringify(r).slice(0, 200));
  const gid = r.goal.id;
  r = await skills.runSkill('goals-tracking', { action: 'update', id: gid, value: 4, note: 'چهار کتاب خوانده شد' }, CTX);
  check('goal update to 4/10 = 40%', r.ok && r.goal.percent === 40, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('goals-tracking', { action: 'commit', what: 'فرستادن فایل به علی', who: 'علی', due: '2026-12-03' }, CTX);
  check('commitment add ok', r.ok && r.commitment && r.commitment.what.includes('فرستادن'), JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('goals-tracking', { action: 'complete', id: gid }, CTX);
  check('goal complete -> done, 100%', r.ok && r.goal.done === true && r.goal.percent === 100, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('goals-tracking', { action: 'list' }, CTX);
  check('goal list shows 1 goal', r.ok && r.goals.length === 1, JSON.stringify(r).slice(0, 200));

  console.log('== financial-planning (PORTED) ==');
  r = await skills.runSkill('financial-planning', { kind: 'budget', income: 100, expenses: [{ name: 'اجاره', amount: 30 }, { name: 'خوراک', amount: 20 }] }, CTX);
  check('budget: total 50, remaining 50, savings 50%', r.ok && r.totalExpenses === 50 && r.remaining === 50 && r.savingsRatePct === 50, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('financial-planning', { kind: 'affordability', price: 100, savings: 60, income: 100, monthlyCosts: 50 }, CTX);
  check('affordability: affordable, free 50, max 210', r.ok && r.verdict === 'affordable' && r.freeMonthly === 50 && r.maxAffordablePrice === 210, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('financial-planning', { kind: 'affordability', price: 1000, savings: 10, income: 100, monthlyCosts: 90 }, CTX);
  check('affordability: not-yet with months needed', r.ok && r.verdict === 'not-yet' && r.monthsNeeded === 99, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('financial-planning', { kind: 'loan', price: 120, downPayment: 20, annualRatePct: 0, months: 10 }, CTX);
  check('loan 0%: monthly 10, interest 0', r.ok && r.monthlyPayment === 10 && r.totalInterest === 0, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('financial-planning', { kind: 'loan', price: 1200, downPayment: 0, annualRatePct: 12, months: 12 }, CTX);
  check('loan 12%/12mo: monthly ~106.62', r.ok && r.monthlyPayment > 106.5 && r.monthlyPayment < 106.8, JSON.stringify(r).slice(0, 200));

  console.log('== health-review (PORTED) ==');
  r = await skills.runSkill('health-review', { action: 'log', weightKg: 80, steps: 8000, sleepHours: 7, workoutMinutes: 30, workoutType: 'پیاده‌روی' }, CTX);
  check('health log 1 ok', r.ok && r.entry.weightKg === 80, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('health-review', { action: 'log', weightKg: 79 }, CTX);
  check('health log 2 ok', r.ok && r.entry.weightKg === 79, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('health-review', { action: 'review', days: 30 }, CTX);
  check('health review: weight avg 79.5, trend down', r.ok && r.weightKg.avg === 79.5 && r.weightKg.trend === 'down', JSON.stringify(r).slice(0, 200));
  check('health review: steps count 1, disclaimer present', r.ok && r.steps.count === 1 && typeof r.disclaimer === 'string' && r.disclaimer.includes('پزشک'), JSON.stringify(r).slice(0, 200));

  console.log('== meeting-follow-up (PORTED) ==');
  const notes = 'جلسه‌ی انتشار\nتصمیم: انتشار نسخه‌ی تازه تایید شد.\nمسئول: علیرضا — انتشار نسخه تا ۵ آذر.\nباید خبر انتشار نوشته شود.';
  r = await skills.runSkill('meeting-follow-up', { title: 'جلسه‌ی انتشار', text: notes }, CTX_NOAI);
  check('meeting extractive: decisions+actions found', r.ok && r.method === 'extractive' && r.decisions.length >= 1 && r.actions.length >= 1, JSON.stringify(r).slice(0, 300));
  check('meeting extractive: .md file exists on disk', r.ok && r.file && fs.existsSync(r.file) && fs.readFileSync(r.file, 'utf8').includes('تصمیم'), String(r.file));
  r = await skills.runSkill('meeting-follow-up', { title: 'جلسه‌ی انتشار', text: notes }, CTX);
  check('meeting AI: method ai, 1 decision, 2 actions', r.ok && r.method === 'ai' && r.decisions.length === 1 && r.actions.length === 2, JSON.stringify(r).slice(0, 300));
  check('meeting AI: owner kept, unknown stays unknown', r.ok && r.actions[0].owner === 'علیرضا' && r.actions[1].owner === null, JSON.stringify(r).slice(0, 300));

  console.log('== deep-research / deep-research-sources (PORTED, rewired) ==');
  r = await skills.runSkill('deep-research', { topic: 'هوش مصنوعی' }, CTX_NOAI);
  check('research extractive: ok, sources >= 5, summary cites [1]', r.ok && r.sourceCount >= 5 && r.summary.includes('[1]'), `sources=${r.sourceCount} method=${r.method}`);
  check('research: 4 angles run, OpenAlex found 1', r.ok && r.angles.length === 4 && (r.papers.find((p) => p.lane === 'OpenAlex') || {}).found === 1, JSON.stringify(r.papers));
  check('research: Persian lanes honestly reported (no browser here)', r.ok && r.papers.some((p) => p.lane === 'SID' && p.found === 0), JSON.stringify(r.papers));
  r = await skills.runSkill('deep-research', { topic: 'هوش مصنوعی' }, CTX);
  check('research AI: method ai, summary cites [1]', r.ok && r.method === 'ai' && r.summary.includes('[1]'), `method=${r.method}`);
  r = await skills.runSkill('deep-research-sources', { query: 'هوش مصنوعی' }, CTX_NOAI);
  check('deep-research-sources rewired to research.js flow', r.ok && r.kind === 'deep-research' && r.sourceCount >= 5, `kind=${r.kind} sources=${r.sourceCount}`);

  console.log('== contacts-list (PORTED, cannot-transfer adaptation) ==');
  r = await skills.runSkill('contacts-list', { action: 'add', name: 'Test Person', phone: '+98-912-000-0000', note: 'تست' }, CTX);
  check('contact add ok', r.ok && r.contact.name === 'Test Person', JSON.stringify(r).slice(0, 200));
  check('contact add carries the limit note', r.ok && typeof r.limitNote === 'string' && r.limitNote.includes('گوشی'), JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('contacts-list', { action: 'add', name: 'Test Person', phone: 'x' }, CTX);
  check('duplicate contact refused', r.ok === false, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('contacts-list', { action: 'search', query: 'test' }, CTX);
  check('contact search finds 1', r.ok && r.count === 1, JSON.stringify(r).slice(0, 200));

  console.log('== knowledge-organization (NEEDS-ACCOUNT) ==');
  r = await skills.runSkill('knowledge-organization', { action: 'list' }, CTX);
  check('drive list without token: needsAccount + exact step', r.ok === false && r.needsAccount === true && String(r.error).includes('GOOGLE_DRIVE_TOKEN'), JSON.stringify(r).slice(0, 300));
  r = await skills.runSkill('knowledge-organization', { action: 'read', docId: 'abc123' }, CTX);
  check('drive read without token: needsAccount', r.ok === false && r.needsAccount === true, JSON.stringify(r).slice(0, 200));

  console.log('== payment-preparation (CANNOT-TRANSFER) ==');
  r = await skills.runSkill('payment-preparation', { to: 'فروشگاه تست', amount: 50000, currency: 'تومان', reason: 'خرید کتاب' }, CTX);
  check('payment draft needs confirm first', r.ok === false && r.needsConfirm === true && r.draft.amount === 50000, JSON.stringify(r).slice(0, 300));
  r = await skills.runSkill('payment-preparation', { to: 'فروشگاه تست', amount: 50000, currency: 'تومان', reason: 'خرید کتاب', confirmed: true }, CTX);
  check('payment draft confirmed: still only a draft', r.ok && r.kind === 'payment-draft' && String(r.note).includes('پرداخت نیست'), JSON.stringify(r).slice(0, 300));
  r = await skills.runSkill('payment-preparation', { action: 'pay', reason: 'خرید' }, CTX);
  check('real pay request refused with cause', r.ok === false && r.cannotTransfer === true, JSON.stringify(r).slice(0, 200));

  console.log('== call-preparation (CANNOT-TRANSFER) ==');
  r = await skills.runSkill('call-preparation', { business: 'بانک تست', purpose: 'پیگیری وام', questions: ['وام من چه وضعیتی دارد؟'] }, CTX_NOAI);
  check('call script template: has business + question', r.ok && (r.method === 'template' || r.method === 'template-ai-failed') && r.script.includes('بانک تست') && r.script.includes('وام من'), JSON.stringify(r).slice(0, 200));
  check('call script states it cannot place the call', r.ok && r.cannotTransfer === true && String(r.cause).includes('تلفن ندارد'), JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('call-preparation', { business: 'بانک تست', purpose: 'پیگیری وام' }, CTX);
  check('call script AI polish: method ai', r.ok && r.method === 'ai', `method=${r.method}`);

  console.log('== travel (REWIRED to travel.js) ==');
  r = await skills.runSkill('travel', { destination: 'تهران', date: '2026-12-01', costLines: [{ name: 'بلیط', amount: 100 }, { name: 'هتل', amount: 200 }] }, CTX);
  check('travel: flights+hotels+restaurants+events searched', r.ok && r.flights.length >= 1 && r.hotels.length >= 1 && r.restaurants.length >= 1 && r.events.length >= 1, `f=${r.flights.length} h=${r.hotels.length}`);
  check('travel: weather + 2-day forecast', r.ok && r.weather.ok && r.forecast.length === 2, JSON.stringify(r.forecast).slice(0, 150));
  check('travel: Jalali date + trip cost 300', r.ok && typeof r.dateJalali === 'string' && r.dateJalali.length > 0 && r.cost && r.cost.total === 300, `jalali=${r.dateJalali} cost=${JSON.stringify(r.cost)}`);
  check('travel: booking limit stated', r.ok && String(r.bookingNote).includes('رزرو واقعی'), String(r.bookingNote).slice(0, 120));

  console.log('== already-there capabilities (verify, not re-port) ==');
  check('browse.js: login/signup/detectChallenge/openPage exist',
    typeof browse.loginWith === 'function' && typeof browse.signupWith === 'function'
    && typeof browse.detectChallenge === 'function' && typeof browse.openPage === 'function');
  check('browser available via test mock (no real launch)', browse.isBrowserAvailable().available === true, JSON.stringify(browse.isBrowserAvailable()));
  r = await skills.runSkill('email', { action: 'list' }, CTX);
  check('email without Gmail token: honest refusal', r.ok === false && String(r.error).includes('GMAIL_ACCESS_TOKEN'), JSON.stringify(r).slice(0, 200));
  check('email module hasToken false', email.hasToken() === false);
  const sched = new Scheduler();
  const rem = sched.addReminder(999001, 999001, 'یادآوری تست', 60);
  check('scheduler: reminder added (in-process, while awake)', rem.ok && typeof rem.id === 'string', JSON.stringify(rem));
  check('scheduler: reminder listed back', sched.listReminders(999001).length === 1);
  const un = sched.cancelReminder(999001, rem.id);
  check('scheduler: reminder cancelled', un.ok === true);
  const note = sched.addNote(999001, 'یادداشت تست');
  check('scheduler: note added', note.ok === true);
  r = await docs.createDoc('docx', path.join(OUT_DIR, 'parity-doc.docx'), 'سند تست', ['خط یک', 'خط دو']);
  check('docs: docx created + verified on disk', r.ok && fs.existsSync(path.join(OUT_DIR, 'parity-doc.docx')), JSON.stringify(r).slice(0, 300));
  r = await docs.createDoc('xlsx', path.join(OUT_DIR, 'parity-sheet.xlsx'), 'جدول تست', ['ردیف یک']);
  check('docs: xlsx created + verified on disk', r.ok && fs.existsSync(path.join(OUT_DIR, 'parity-sheet.xlsx')), JSON.stringify(r).slice(0, 300));
  r = await docs.createDoc('pptx', path.join(OUT_DIR, 'parity-deck.pptx'), 'ارائه‌ی تست', ['اسلاید یک']);
  console.log(`  info - pptx on this VM: ok=${r.ok} ${r.ok ? 'created' : String(r.error).slice(0, 160)}`);
  check('docs: pptx created and verified (python-pptx 1.0.2 works from the repo dir)',
    r.ok === true && fs.existsSync(path.join(OUT_DIR, 'parity-deck.pptx')));
  r = await audio.speakText('سلام، این یک تست است.', path.join(OUT_DIR, 'parity-speak.wav'), 'fa');
  console.log(`  info - speakText on this VM: ok=${r.ok} ${r.ok ? 'created' : String(r.error).slice(0, 160)}`);
  check('tts: espeak-ng either speaks or honestly refuses (absent on this VM; installed by codespace setup script)',
    r.ok === true || (r.ok === false && /espeak/i.test(String(r.error))));

  console.log('== office-files (PORTED, OFFICE section) ==');
  const officeDocx = path.join(OUT_DIR, 'parity-office.docx');
  r = await skills.runSkill('office-files', { action: 'create', kind: 'docx', title: 'سند تست آفیس', lines: ['خط یک', 'خط دو'], outFile: officeDocx }, CTX);
  check('office create docx: ok + verified + paragraphs>=2', r.ok && r.verified && r.info && r.info.paragraphs >= 2, JSON.stringify(r).slice(0, 300));
  r = await skills.runSkill('office-files', { action: 'edit', kind: 'docx', file: officeDocx, append: 'خط سه' }, CTX);
  check('office edit docx append: paragraphs grew to >=3', r.ok && r.info && r.info.paragraphs >= 3, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('office-files', { action: 'extract', file: officeDocx }, CTX);
  check('office extract docx: contains appended line', r.ok && r.lines.some((l) => l.includes('خط سه')), JSON.stringify(r).slice(0, 200));
  const officeXlsx = path.join(OUT_DIR, 'parity-office.xlsx');
  r = await skills.runSkill('office-files', { action: 'create', kind: 'xlsx', title: 'جدول تست', lines: ['ردیف یک'], outFile: officeXlsx }, CTX);
  check('office create xlsx ok + verified', r.ok && r.verified, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('office-files', { action: 'edit', kind: 'xlsx', file: officeXlsx, cell: 'B2', value: 'مقدار تست' }, CTX);
  check('office edit xlsx set B2: rows>=2', r.ok && r.rows >= 2, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('office-files', { action: 'extract', file: officeXlsx }, CTX);
  check('office extract xlsx: contains set value', r.ok && r.lines.some((l) => l.includes('مقدار تست')), JSON.stringify(r).slice(0, 200));
  const officePptx = path.join(OUT_DIR, 'parity-office.pptx');
  r = await skills.runSkill('office-files', { action: 'create', kind: 'pptx', title: 'ارائه‌ی تست', lines: ['اسلاید یک'], outFile: officePptx }, CTX);
  check('office create pptx ok + verified', r.ok && r.verified, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('office-files', { action: 'edit', kind: 'pptx', file: officePptx, append: 'اسلاید دو' }, CTX);
  check('office edit pptx append: slides==2', r.ok && r.info && r.info.slides === 2, JSON.stringify(r).slice(0, 200));
  const officePdf = path.join(OUT_DIR, 'parity-office.pdf');
  r = await skills.runSkill('office-files', { action: 'convert', file: officeDocx, to: 'pdf', outFile: officePdf }, CTX);
  check('office convert docx->pdf via soffice: real pdf on disk', r.ok && r.verified && fs.existsSync(officePdf), JSON.stringify(r).slice(0, 300));
  const pdfInfo = await docs.docInfo(officePdf);
  check('office converted pdf: pypdf reads >=1 page', pdfInfo.ok && pdfInfo.pages >= 1, JSON.stringify(pdfInfo).slice(0, 200));
  const officeZip = path.join(OUT_DIR, 'parity-office-comp.docx');
  r = await skills.runSkill('office-files', { action: 'compress', file: officeDocx, outFile: officeZip }, CTX);
  check('office compress docx: out exists + bytes reported', r.ok && fs.existsSync(officeZip) && r.from_bytes > 0 && r.to_bytes > 0 && typeof r.saved_bytes === 'number', JSON.stringify(r).slice(0, 300));
  const zipInfo = await docs.docInfo(officeZip);
  check('office compressed docx: still opens (info reads it)', zipInfo.ok && zipInfo.paragraphs >= 3, JSON.stringify(zipInfo).slice(0, 200));
  r = await skills.runSkill('office-files', { action: 'summarize', file: officeDocx }, CTX_NOAI);
  check('office summarize (no AI): extractive + contains doc lines', r.ok && ['extractive', 'extractive-ai-failed'].includes(r.method) && r.summary.includes('خط یک'), JSON.stringify(r).slice(0, 300));
  r = await skills.runSkill('office-files', { action: 'compress', file: officePdf, outFile: path.join(OUT_DIR, 'parity-office-comp.pdf') }, CTX);
  check('office compress pdf: honest refusal (needs Ghostscript)', r.ok === false && /Ghostscript/i.test(String(r.error)), JSON.stringify(r).slice(0, 200));

  console.log('== shopping-assistant (PORTED, SHOPPING section) ==');
  r = await skills.runSkill('shopping-assistant', { action: 'compare', product: 'گوشی تست' }, CTX);
  check('shopping compare: torob 2 items, cheapest 45000000', r.ok && r.torob.length === 2 && r.cheapest && r.cheapest.priceRial === 45000000, JSON.stringify(r).slice(0, 300));
  check('shopping compare: checkedAt stamped + torob lane found 2', r.ok && typeof r.checkedAt === 'string' && r.lanes.torob.found === 2, JSON.stringify(r.lanes));
  r = await skills.runSkill('buying-assistance', { query: 'گوشی تست' }, CTX);
  check('buying-assistance rewired to comparePrices', r.ok && r.kind === 'price-compare' && r.cheapest.priceRial === 45000000, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('product-checking-reviews', { query: 'گوشی تست' }, CTX_NOAI);
  check('reviews (no AI): extractive + cites [1] + sources', r.ok && ['extractive', 'extractive-ai-failed'].includes(r.method) && r.summary.includes('[1]') && r.sources.length >= 1, JSON.stringify(r).slice(0, 300));
  r = await skills.runSkill('shopping-assistant', { action: 'order', item: 'گوشی تست', shop: 'فروشگاه تست', price: 45000000 }, CTX);
  check('order draft: needs confirm first', r.ok === false && r.needsConfirm === true, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('shopping-assistant', { action: 'order', item: 'گوشی تست', shop: 'فروشگاه تست', price: 45000000, confirmed: true }, CTX);
  check('order confirmed w/o account: names account+payment', r.ok === false && r.needsAccount === true && String(r.error).includes('حساب'), JSON.stringify(r).slice(0, 300));
  r = await skills.runSkill('shopping-assistant', { action: 'order', item: 'گوشی تست', shop: 'فروشگاه تست', price: 45000000, confirmed: true, account: 'حساب تست', payment: 'کارت تست' }, CTX);
  check('order confirmed w/ account: draft only, never executed', r.ok && r.kind === 'order-draft' && String(r.note).includes('سفارش نیست'), JSON.stringify(r).slice(0, 300));

  console.log('== honesty rule (cross-cutting, user order 00:08) ==');
  const receipt0 = work.createReceipt('honesty-probe');
  let threw = false;
  try { receipt0.requireTool(); } catch { threw = true; }
  check('receipt.requireTool refuses a done-claim with no tool run', threw === true);
  receipt0.markTool('docstool-create');
  check('receipt.requireTool passes after a real tool ran', (() => { try { receipt0.requireTool(); return true; } catch { return false; } })());
  const flagged = work.flagUnverifiedClaims('فایل ساخته شد', [], true);
  check('flagUnverifiedClaims flags a file claim with no tool run', flagged.includes('ساخته شد') && flagged.length > 'فایل ساخته شد'.length);
  const clean = work.flagUnverifiedClaims('فایل ساخته شد', ['docstool-create'], true);
  check('flagUnverifiedClaims leaves a claim alone after a real tool run', clean === 'فایل ساخته شد');
  r = await skills.runSkill('goals-tracking', { action: 'list' }, CTX);
  check('honesty: goal still on disk after complete (re-read, not memory)', r.ok && r.goals.length === 1 && r.goals[0].done === true, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('health-review', { action: 'review', days: 30 }, CTX);
  check('honesty: health review counts only logged entries', r.ok && r.entries === 2 && r.weightKg.count === 2, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('contacts-list', { action: 'search', query: 'test' }, CTX);
  check('honesty: contact found by re-search, not by claim', r.ok && r.count === 1, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('deep-research', { topic: 'هوش مصنوعی' }, CTX_NOAI);
  check('honesty: research summary cites numbered live sources', r.ok && r.summary.includes('[1]') && r.sources.every((s) => s.url), JSON.stringify(r).slice(0, 200));

  console.log('== live-status producer contract (umbrella bar 00:12) ==');
  function makeCollector(ai) {
    const phases = [];
    return { phases, ctx: { ...CTX, ai: ai || aiOk, onProgress: (e) => phases.push(e.phase) } };
  }
  let col = makeCollector();
  r = await skills.runSkill('deep-research', { topic: 'هوش مصنوعی' }, col.ctx);
  check('research phases: searching -> thinking -> done, in order', r.ok && col.phases[0] === 'searching' && col.phases[col.phases.length - 1] === 'done' && col.phases.includes('thinking'), col.phases.join(','));
  aiCalls = 0;
  const stopCtx = { ...CTX, ai: aiCounting, onProgress: () => {}, shouldStop: () => true };
  r = await skills.runSkill('deep-research', { topic: 'هوش مصنوعی' }, stopCtx);
  check('research stop: stopped:true, AI never called', r.ok === false && r.stopped === true && aiCalls === 0, `stopped=${r.stopped} aiCalls=${aiCalls}`);
  col = makeCollector();
  r = await skills.runSkill('office-files', { action: 'convert', file: officeDocx, to: 'pdf', outFile: path.join(OUT_DIR, 'parity-office2.pdf') }, col.ctx);
  check('office convert phases: working -> done', r.ok && col.phases.includes('working') && col.phases[col.phases.length - 1] === 'done', col.phases.join(','));
  col = makeCollector();
  r = await skills.runSkill('shopping-assistant', { action: 'compare', product: 'گوشی تست' }, col.ctx);
  check('shopping compare phases: searching -> done', r.ok && col.phases[0] === 'searching' && col.phases[col.phases.length - 1] === 'done', col.phases.join(','));
  col = makeCollector();
  r = await skills.runSkill('meeting-follow-up', { title: 'جلسه‌ی انتشار', text: notes }, col.ctx);
  check('meeting phases: thinking -> working -> done', r.ok && col.phases.includes('thinking') && col.phases.includes('working') && col.phases[col.phases.length - 1] === 'done', col.phases.join(','));
  col = makeCollector();
  r = await skills.runSkill('travel', { destination: 'تهران', date: '2026-12-01' }, col.ctx);
  check('travel phases: searching -> done', r.ok && col.phases[0] === 'searching' && col.phases[col.phases.length - 1] === 'done', col.phases.join(','));

  console.log('== approval gate (cross-cutting, user order 2026-12-02 00:20) ==');
  check('approval TTL is 5 minutes', approval.APPROVAL_TTL_MS === 5 * 60 * 1000);
  check('approval classify: order/goal-delete/contact-delete gated', ['order', 'goal-delete', 'contact-delete'].every((k) => approval.classify(k) && approval.classify(k).gate === 'gated'));
  check('approval classify: goal-add/health-log request-is-approval', approval.classify('goal-add').gate === 'request' && approval.classify('health-log').gate === 'request');
  check('approval classify: research/price-compare read-only', approval.classify('research').gate === 'read-only' && approval.classify('price-compare').gate === 'read-only');
  const prop = approval.propose('order', 'سفارش تست', { action: 'order', item: 'x' });
  check('approval propose shape: needsConfirm + skill-confirm + fresh expiry', prop.ok === false && prop.needsConfirm === true && prop.confirmKind === 'skill-confirm' && approval.isApprovalFresh(prop) && prop.expiresAt - Date.now() > 4 * 60 * 1000);
  check('approval expiry: past expiresAt is not fresh', approval.isApprovalFresh({ expiresAt: Date.now() - 1000 }) === false);
  check('approval isConfirmed: only explicit true counts', approval.isConfirmed({ confirmed: true }) && !approval.isConfirmed({ confirmed: 'yes' }) && !approval.isConfirmed({}));
  r = await skills.runSkill('shopping-assistant', { action: 'order', item: 'گوشی تست', shop: 'فروشگاه تست', price: 45000000 }, CTX);
  check('gate order: unconfirmed proposes, never executes', r.ok === false && r.needsConfirm === true && r.confirmKind === 'skill-confirm' && r.confirmDetail.includes('گوشی تست') && r.confirmDetail.includes('فروشگاه تست') && r.confirmArgs.action === 'order' && r.confirmArgs.item === 'گوشی تست', JSON.stringify(r).slice(0, 300));
  r = await skills.runSkill('shopping-assistant', { ...r.confirmArgs, confirmed: true, account: 'حساب تست', payment: 'کارت تست' }, CTX);
  check('gate order: تایید re-run with recorded args produces the draft', r.ok && r.kind === 'order-draft', JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('goals-tracking', { action: 'add', title: 'هدف حذف تست' }, CTX);
  check('gate goal-delete setup: goal added', r.ok === true);
  r = await skills.runSkill('goals-tracking', { action: 'list' }, CTX);
  const delGoal = (r.goals || []).find((g) => g.title === 'هدف حذف تست');
  const delGoalId = delGoal && delGoal.id;
  check('gate goal-delete setup: id found in list', !!delGoalId);
  r = await skills.runSkill('goals-tracking', { action: 'delete', id: delGoalId }, CTX);
  check('gate goal-delete: unconfirmed proposes, names the goal', r.ok === false && r.needsConfirm === true && r.confirmKind === 'skill-confirm' && r.confirmDetail.includes('هدف حذف تست') && r.confirmArgs.action === 'delete' && r.confirmArgs.id === delGoalId, JSON.stringify(r).slice(0, 300));
  r = await skills.runSkill('goals-tracking', { action: 'list' }, CTX);
  check('gate goal-delete: goal still there before تایید', r.ok && r.goals.some((g) => g.id === delGoalId));
  r = await skills.runSkill('goals-tracking', { action: 'delete', id: delGoalId, confirmed: true }, CTX);
  check('gate goal-delete: تایید executes the delete once', r.ok && r.removed && r.removed.id === delGoalId, JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('goals-tracking', { action: 'delete', id: delGoalId, confirmed: true }, CTX);
  check('gate goal-delete: second تایید finds nothing (single use)', r.ok === false && String(r.error).includes('پیدا نشد'), JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('contacts-list', { action: 'add', name: 'مخاطب حذف تست', phone: '09120000000' }, CTX);
  check('gate contact-delete setup: contact added', r.ok === true);
  r = await skills.runSkill('contacts-list', { action: 'remove', name: 'مخاطب حذف تست' }, CTX);
  check('gate contact-delete: unconfirmed proposes, names the contact', r.ok === false && r.needsConfirm === true && r.confirmKind === 'skill-confirm' && r.confirmDetail.includes('مخاطب حذف تست') && r.confirmArgs.action === 'remove', JSON.stringify(r).slice(0, 300));
  r = await skills.runSkill('contacts-list', { action: 'search', query: 'مخاطب حذف تست' }, CTX);
  check('gate contact-delete: contact still there before تایید', r.ok && r.count === 1);
  r = await skills.runSkill('contacts-list', { action: 'remove', name: 'مخاطب حذف تست', confirmed: true }, CTX);
  check('gate contact-delete: تایید executes the removal once', r.ok && r.removed && r.removed.name === 'مخاطب حذف تست', JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('contacts-list', { action: 'remove', name: 'مخاطب حذف تست', confirmed: true }, CTX);
  check('gate contact-delete: second تایید finds nothing (single use)', r.ok === false && String(r.error).includes('در فهرست نیست'), JSON.stringify(r).slice(0, 200));
  r = await skills.runSkill('deep-research', { topic: 'هوش مصنوعی' }, CTX_NOAI);
  check('gate read-only: research never proposes', r.ok && !('needsConfirm' in r));
  r = await skills.runSkill('shopping-assistant', { action: 'compare', product: 'گوشی تست' }, CTX);
  check('gate read-only: price compare never proposes', r.ok && !('needsConfirm' in r));
  r = await skills.runSkill('financial-planning', { kind: 'budget', income: 100, expenses: [{ name: 'اجاره', amount: 30 }, { name: 'خوراک', amount: 20 }] }, CTX);
  check('gate read-only: finance calc never proposes', r.ok && !('needsConfirm' in r));

  console.log(`\nparity: ${pass} passed, ${fail} failed${fail ? ` :: ${failures.join(', ')}` : ''}`);
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error('parity test crashed:', err); process.exit(2); });
