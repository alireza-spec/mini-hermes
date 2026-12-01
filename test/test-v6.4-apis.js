// test-v6.4-apis.js — API inventory pass (2026-12-02).
// Stub-fetch tests for the four new v6.4 modules: translate.js,
// aifallback.js, worldtime.js, holidays.js. No network: every fetch
// is an injected stub returning canned bodies in the REAL upstream
// shape (MyMemory 200 + 429-quota body proven live 2026-12-02,
// Nager.Date US 2026 entries proven live, timeapi.io / WorldTimeAPI
// documented shapes). Run: node test/test-v6.4-apis.js
'use strict';

const assert = require('node:assert');
const translate = require('../translate');
const aifallback = require('../aifallback');
const worldtime = require('../worldtime');
const holidays = require('../holidays');

let pass = 0;
let fail = 0;
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { pass += 1; console.log(`ok - ${name}`); })
    .catch((err) => { fail += 1; console.log(`FAIL - ${name}: ${err.message}`); });
}

function stubFetch(handler) {
  return async (url, opts) => handler(String(url), opts || {});
}
function jsonBody(obj, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => obj, text: async () => JSON.stringify(obj) };
}

(async () => {
  // --- translate.js: MyMemory success -------------------------------
  await check('mymemory: en->fa success parses translatedText', async () => {
    const fetchImpl = stubFetch((url) => {
      assert.ok(url.includes('api.mymemory.translated.net/get'), url);
      assert.ok(url.includes('langpair=en%7Cfa') || url.includes('langpair=en|fa'), url);
      return jsonBody({ responseData: { translatedText: 'سلام دنیا' }, responseStatus: 200 });
    });
    const r = await translate.mymemoryTranslate('Hello world', 'en', 'fa', fetchImpl);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.translation, 'سلام دنیا');
    assert.strictEqual(r.source, 'MyMemory');
  });

  // --- translate.js: MyMemory quota warning is a refusal, not text --
  await check('mymemory: 429 quota warning is refused, never delivered', async () => {
    const fetchImpl = stubFetch(() => jsonBody({
      responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.' },
      responseStatus: 429,
    }));
    const r = await translate.mymemoryTranslate('Hello world', 'en', 'fa', fetchImpl);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.quota, true);
    assert.ok(!String(r.translation || '').includes('MYMEMORY'), 'quota text must never be a translation');
  });

  // --- translate.js: chunking keeps q under 500 bytes ----------------
  await check('mymemory: long Persian text is chunked under 500 bytes', async () => {
    const seen = [];
    const fetchImpl = stubFetch((url) => {
      const q = new URL(url).searchParams.get('q');
      seen.push(Buffer.byteLength(q, 'utf8'));
      return jsonBody({ responseData: { translatedText: `TR:${q.slice(0, 10)}` }, responseStatus: 200 });
    });
    const long = 'سلام دنیا. '.repeat(120); // ~1,400 bytes
    const r = await translate.mymemoryTranslate(long, 'fa', 'en', fetchImpl);
    assert.strictEqual(r.ok, true);
    assert.ok(seen.length > 1, `expected several chunks, got ${seen.length}`);
    assert.ok(seen.every((n) => n <= 500), `chunk over 500 bytes: ${seen}`);
    assert.strictEqual(r.chunks, seen.length);
  });

  // --- translate.js: DeepL missing key refuses with env var name ----
  await check('deepl: missing key refuses naming DEEPL_API_KEY', async () => {
    delete process.env.DEEPL_API_KEY;
    const r = await translate.deeplTranslate('Hello', 'en', 'de', stubFetch(() => { throw new Error('must not fetch without a key'); }));
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.missingKey, true);
    assert.ok(r.error.includes('DEEPL_API_KEY'));
  });

  // --- translate.js: DeepL skips Persian honestly --------------------
  await check('deepl: fa target is skipped (DeepL has no Persian)', async () => {
    process.env.DEEPL_API_KEY = 'test-key:fx';
    const r = await translate.deeplTranslate('Hello', 'en', 'fa', stubFetch(() => { throw new Error('must not fetch for fa'); }));
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.unsupported, true);
    delete process.env.DEEPL_API_KEY;
  });

  // --- translate.js: DeepL success parses translations[0].text ------
  await check('deepl: success parses translations[0].text, key in header only', async () => {
    process.env.DEEPL_API_KEY = 'test-key:fx';
    let sawAuth = '';
    let sawUrl = '';
    const fetchImpl = stubFetch((url, opts) => {
      sawUrl = url;
      sawAuth = (opts.headers && opts.headers.authorization) || '';
      assert.ok(!url.includes('test-key'), 'key must never be in the URL');
      return jsonBody({ translations: [{ detected_source_language: 'EN', text: 'Hallo Welt' }] });
    });
    const r = await translate.deeplTranslate('Hello world', 'en', 'de', fetchImpl);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.translation, 'Hallo Welt');
    assert.ok(sawUrl.startsWith('https://api-free.deepl.com/v2/translate'), sawUrl);
    assert.strictEqual(sawAuth, 'DeepL-Auth-Key test-key:fx');
    delete process.env.DEEPL_API_KEY;
  });

  // --- translate.js: full chain falls through AI -> DeepL -> MyMemory
  await check('translateText: AI fail + no DeepL key -> MyMemory answers', async () => {
    delete process.env.DEEPL_API_KEY;
    const fetchImpl = stubFetch(() => jsonBody({ responseData: { translatedText: 'سلام' }, responseStatus: 200 }));
    const r = await translate.translateText('Hello', {
      target: 'fa',
      aiFn: async () => ({ ok: false, error: 'کلید هوش مصنوعی تنظیم نشده' }),
      fetchImpl,
    });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.translation, 'سلام');
    assert.strictEqual(r.source, 'MyMemory');
    assert.ok(Array.isArray(r.tried) && r.tried.length >= 2, 'tried lanes must be named');
  });

  // --- aifallback.js: no keys -> missingKeys names env vars ----------
  await check('aifallback: no keys reports GROQ_API_KEY + OPENROUTER_API_KEY', async () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_MODEL;
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }]);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.missingKeys, true);
    assert.ok(r.missing.includes('GROQ_API_KEY'));
    assert.ok(r.error.includes('GROQ_API_KEY'));
  });

  // --- aifallback.js: Groq success via OpenAI-compat shape -----------
  await check('aifallback: Groq answers via /chat/completions', async () => {
    process.env.GROQ_API_KEY = 'gsk_test';
    let sawUrl = '';
    const fetchImpl = stubFetch((url, opts) => {
      sawUrl = url;
      const body = JSON.parse(opts.body);
      assert.strictEqual(body.model, 'llama-3.3-70b-versatile');
      assert.strictEqual(body.stream, false);
      return jsonBody({ choices: [{ message: { content: 'Hi there' } }] });
    });
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }], { fetchImpl });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, 'Hi there');
    assert.strictEqual(r.provider, 'groq');
    assert.ok(sawUrl === 'https://api.groq.com/openai/v1/chat/completions', sawUrl);
    delete process.env.GROQ_API_KEY;
  });

  // --- aifallback.js: OpenRouter without model is skipped honestly ---
  await check('aifallback: OpenRouter key without model is not a lane', async () => {
    delete process.env.GROQ_API_KEY;
    process.env.OPENROUTER_API_KEY = 'sk-or-test';
    delete process.env.OPENROUTER_MODEL;
    const st = aifallback.keyStatus();
    const or = st.lanes.find((l) => l.provider === 'OpenRouter');
    assert.strictEqual(or.configured, false);
    assert.ok(or.hint.includes('OPENROUTER_MODEL'));
    const r = await aifallback.aiTextFallback([{ role: 'user', content: 'hi' }]);
    assert.strictEqual(r.ok, false);
    assert.ok(r.missing.includes('OPENROUTER_MODEL'));
    delete process.env.OPENROUTER_API_KEY;
  });

  // --- worldtime.js: timeapi.io primary parses -----------------------
  await check('worldtime: timeapi.io shape parses (datetime/utcOffset/dst)', async () => {
    const fetchImpl = stubFetch((url) => {
      assert.ok(url.startsWith('https://timeapi.io/api/time/current/zone?timeZone=Asia%2FTehran'), url);
      return jsonBody({ dateTime: '2026-12-02T00:30:00', timeZone: 'Asia/Tehran', dayOfWeek: 'Wednesday', dstActive: false, utcOffset: '+03:30:00' });
    });
    const r = await worldtime.getWorldTime('تهران', fetchImpl);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.source, 'timeapi.io');
    assert.strictEqual(r.zone, 'Asia/Tehran');
    assert.strictEqual(r.time, '00:30:00');
    assert.strictEqual(r.utcOffset, '+03:30:00');
  });

  // --- worldtime.js: fallback to WorldTimeAPI when primary fails -----
  await check('worldtime: WorldTimeAPI fallback parses (datetime/utc_offset)', async () => {
    const fetchImpl = stubFetch((url) => {
      if (url.includes('timeapi.io')) return { ok: false, status: 500, json: async () => ({}), text: async () => '' };
      return jsonBody({ datetime: '2026-12-02T00:30:00.123456+03:30', utc_offset: '+03:30', dst: false, day_of_week: 3, timezone: 'Asia/Tehran' });
    });
    const r = await worldtime.getWorldTime('Asia/Tehran', fetchImpl);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.source, 'WorldTimeAPI');
    assert.strictEqual(r.utcOffset, '+03:30');
  });

  // --- worldtime.js: unknown city is refused, never guessed -----------
  await check('worldtime: unknown place refuses with the name tried', async () => {
    const r = await worldtime.getWorldTime('شهر خیالی', stubFetch(() => { throw new Error('must not fetch'); }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.includes('شهر خیالی'));
  });

  // --- holidays.js: Nager US 2026 parses ------------------------------
  await check('holidays: Nager US 2026 parses date/localName/name', async () => {
    const fetchImpl = stubFetch((url) => {
      assert.ok(url === 'https://date.nager.at/api/v3/PublicHolidays/2026/US', url);
      return jsonBody([
        { date: '2026-01-01', localName: "New Year's Day", name: "New Year's Day", countryCode: 'US', fixed: false, global: true, counties: null, types: ['Public'] },
        { date: '2026-12-25', localName: 'Christmas Day', name: 'Christmas Day', countryCode: 'US', fixed: true, global: true, counties: null, types: ['Public'] },
      ]);
    });
    const r = await holidays.getHolidays(2026, 'US', fetchImpl);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.count, 2);
    assert.strictEqual(r.holidays[0].date, '2026-01-01');
    assert.strictEqual(r.holidays[1].localName, 'Christmas Day');
  });

  // --- holidays.js: Nager IR 204 -> empty list + plain note -----------
  await check('holidays: Nager IR returns empty list with plain note (204)', async () => {
    const fetchImpl = stubFetch(() => ({ ok: true, status: 204, json: async () => [], text: async () => '' }));
    const r = await holidays.getHolidays(2026, 'IR', fetchImpl);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.count, 0);
    assert.ok(String(r.note || '').includes('Nager.Date برای ایران'), r.note || '');
  });

  // --- holidays.js: bad country code refused --------------------------
  await check('holidays: bad country code refused before any fetch', async () => {
    const r = await holidays.getHolidays(2026, 'USA', stubFetch(() => { throw new Error('must not fetch'); }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.includes('USA'));
  });

  // --- holidays.js: isPublicHoliday true/false ------------------------
  await check('holidays: isPublicHoliday returns a boolean, never a guess', async () => {
    const fetchImpl = stubFetch(() => jsonBody(true));
    const r = await holidays.isPublicHoliday('US', '2026-12-25', fetchImpl);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.isHoliday, true);
  });

  // --- skills.js still loads + the three edited skills dispatch -------
  await check('skills.js loads and translation-general uses the new chain', async () => {
    const skills = require('../skills');
    const cov = skills.listSkills();
    assert.ok(cov.total >= 160, `expected >=160 skills, got ${cov.total}`);
    const fetchImpl = stubFetch(() => jsonBody({ responseData: { translatedText: 'سلام' }, responseStatus: 200 }));
    const r = await skills.runSkill('translation-general', { text: 'Hello', target: 'فارسی' }, {
      fetchImpl,
      ai: async () => ({ ok: false, error: 'no key' }),
      userId: 1, chatId: 1,
    });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.translation, 'سلام');
  });

  await check('skills.js time-timezones keeps Intl clock + adds live lane', async () => {
    const skills = require('../skills');
    const fetchImpl = stubFetch(() => jsonBody({ dateTime: '2026-12-02T00:30:00', timeZone: 'Asia/Tehran', dayOfWeek: 'Wednesday', dstActive: false, utcOffset: '+03:30:00' }));
    const r = await skills.runSkill('time-timezones', { zone: 'تهران' }, { fetchImpl, userId: 1, chatId: 1 });
    assert.strictEqual(r.ok, true);
    assert.ok(Array.isArray(r.worldClock) && r.worldClock.length > 0, 'Intl clock must survive');
    assert.ok(Array.isArray(r.live) && r.live.length === 1 && r.live[0].ok, 'live lane must be present');
    assert.strictEqual(r.live[0].source, 'timeapi.io');
  });

  await check('skills.js occasions-events adds Nager holidays for a country', async () => {
    const skills = require('../skills');
    const fetchImpl = stubFetch(() => jsonBody([
      { date: '2026-12-25', localName: 'Christmas Day', name: 'Christmas Day', countryCode: 'US', fixed: true, global: true, counties: null, types: ['Public'] },
    ]));
    const r = await skills.runSkill('occasions-events', { year: 2026, country: 'US' }, { fetchImpl, userId: 1, chatId: 1 });
    assert.strictEqual(r.ok, true);
    assert.ok(Array.isArray(r.occasions) && r.occasions.length > 0, 'Jalali occasions must survive');
    assert.strictEqual(r.holidays.ok, true);
    assert.strictEqual(r.holidays.count, 1);
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error('harness error:', err);
  process.exit(1);
});
