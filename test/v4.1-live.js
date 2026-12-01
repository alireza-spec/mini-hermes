// v4.1 live-data tests — Mini-Hermes. STUBBED fetch only, no real network.
// Run: node test/v4.1-live.js   (exit 0 = all pass)
// Live probe (real network, opt-in only): LIVE_PROBE=1 node test/v4.1-live.js
//
// Covers the v4.1 defects (user phone test 2026-12-01):
// - «طلا چنده» got only «دارم چک می‌کنم» and no price: there was no
//   gold-price tool. getGoldPrice reads TGJU's summary API (key
//   `geram18`; `price_geram18` returns HTTP 500) the same way
//   getDollarPrice does, and classifyLiveIntent routes gold questions
//   to it before the generic search branch can swallow them.
// - City input was too strict: «کرج» worked but Latin spellings in
//   any case did not. normalizeCityName lowercases Latin input,
//   trims/collapses whitespace and maps known Latin spellings back to
//   the canonical Persian name, and extractCity uses it (and now also
//   captures a Latin city after «هوای»).
'use strict';

const live = require('../live');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}

function jsonRes(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => '' },
    text: async () => JSON.stringify(obj),
    json: async () => obj,
  };
}

// TGJU-shaped daily history table: columns
// [open, low, high, close, change, change%, greg-date, jalali-date].
function tgjuTable(close, dateJalali = '1405/09/09', greg = '2026/11/30') {
  return {
    draw: null, recordsTotal: 1, recordsFiltered: 1,
    data: [[
      '266,046,000', '257,387,000', '266,046,000', close,
      '<span class="low" dir="ltr">8209000</span>',
      '<span class="low" dir="ltr">3.18%</span>',
      greg, dateJalali,
    ]],
  };
}

// Stub fetch. TGJU geram18 answers with a fixed table (close
// 257,853,000 ریال, the real 1405/09/09 close); the sekke (Emami
// coin) endpoint answers HTTP 500 — the real behaviour probed from
// the build VM 2026-12-01 — unless opts.coinAnswers is set, in which
// case it answers with a fixed table too. Open-Meteo geocoding knows
// Latin names only (Persian names return [] — the v3 defect), so the
// Karaj chain must go through the alias table.
function makeStubFetch(opts = {}) {
  return async (url) => {
    const u = new URL(url);
    if (u.hostname.includes('api.tgju.org')) {
      if (u.pathname.includes('/geram18')) return jsonRes(tgjuTable('257,853,000'));
      if (u.pathname.includes('/sekke')) {
        return opts.coinAnswers
          ? jsonRes(tgjuTable('2,700,000,000'))
          : jsonRes({}, 500);
      }
      return jsonRes({}, 500);
    }
    if (u.hostname.includes('geocoding-api.open-meteo.com')) {
      const name = u.searchParams.get('name');
      let res = [];
      if (name === 'Karaj') {
        res = [{ latitude: 35.84, longitude: 50.96, name: 'Karaj', country: 'Iran' }];
      } else if (name === 'Tehran') {
        res = [{ latitude: 35.69, longitude: 51.42, name: 'Tehran', country: 'Iran' }];
      }
      return jsonRes({ results: res });
    }
    if (u.hostname.includes('api.open-meteo.com')) {
      return jsonRes({ current: {
        temperature_2m: 12.5, relative_humidity_2m: 40,
        weather_code: 1, wind_speed_10m: 8, time: '2026-12-01T17:00',
      } });
    }
    if (u.hostname.includes('nominatim.openstreetmap.org')) {
      return jsonRes([]);
    }
    return jsonRes({}, 404);
  };
}

async function runStubbed() {
  // --- 1. Gold intent -----------------------------------------------------
  check('classify «طلا چنده» -> gold',
    JSON.stringify(live.classifyLiveIntent('طلا چنده')) === JSON.stringify({ kind: 'gold' }),
    JSON.stringify(live.classifyLiveIntent('طلا چنده')));
  check('classify «قیمت طلا چقدره» -> gold',
    live.classifyLiveIntent('قیمت طلا چقدره')?.kind === 'gold');
  check('classify «سکه امامی چنده» -> gold',
    live.classifyLiveIntent('سکه امامی چنده')?.kind === 'gold');
  check('classify «قیمت سکه امروز» -> gold (not search)',
    live.classifyLiveIntent('قیمت سکه امروز')?.kind === 'gold');
  check('classify «گرم طلا چنده» -> gold',
    live.classifyLiveIntent('گرم طلا چنده')?.kind === 'gold');

  // --- 2. Dollar intent still classifies ---------------------------------
  check('classify «دلار چنده» -> dollar (unchanged)',
    live.classifyLiveIntent('دلار چنده')?.kind === 'dollar');
  check('classify «قیمت دلار امروز چنده» -> dollar (unchanged)',
    live.classifyLiveIntent('قیمت دلار امروز چنده')?.kind === 'dollar');

  // --- 3. getGoldPrice, stubbed TGJU --------------------------------------
  const fetch = makeStubFetch();
  const gold = await live.getGoldPrice(fetch);
  check('getGoldPrice ok + source TGJU',
    gold.ok === true && gold.source === 'TGJU', JSON.stringify(gold));
  check('getGoldPrice gram18 close parsed (257,853,000 ریال)',
    gold.gram18Rial === 257853000 && gold.gram18Toman === 25785300,
    JSON.stringify(gold));
  check('getGoldPrice date reported (1405/09/09)',
    gold.dateJalali === '1405/09/09' && gold.dateGregorian === '2026/11/30',
    JSON.stringify(gold));
  check('getGoldPrice change parsed',
    gold.changeRial === 8209000 && gold.changePct === '3.18%',
    JSON.stringify(gold));
  check('getGoldPrice omits sekkehToman when the coin endpoint 500s, and says so',
    gold.sekkehToman === undefined && typeof gold.sekkehError === 'string' && gold.sekkehError.length > 0,
    JSON.stringify(gold));

  const goldCoin = await live.getGoldPrice(makeStubFetch({ coinAnswers: true }));
  check('getGoldPrice parses sekkehToman when the coin endpoint answers',
    goldCoin.ok === true && goldCoin.sekkehToman === 270000000 && goldCoin.sekkehError === undefined,
    JSON.stringify(goldCoin));

  const goldFail = await live.getGoldPrice(async () => jsonRes({}, 500));
  check('getGoldPrice TGJU failure -> { ok:false } with a plain reason, never a guessed price',
    goldFail.ok === false && typeof goldFail.error === 'string' && goldFail.error.length > 0,
    JSON.stringify(goldFail));

  // --- 4. City normalisation ----------------------------------------------
  for (const form of ['Karaj', 'karaj', 'KARAJ', ' کرج ', '  KARAJ  ']) {
    check(`normalizeCityName(${JSON.stringify(form)}) -> «کرج»`,
      live.normalizeCityName(form) === 'کرج', live.normalizeCityName(form));
  }
  check('normalizeCityName « کرج » -> «کرج»',
    live.normalizeCityName(' کرج ') === 'کرج');
  check('normalizeCityName Tehran -> «تهران»',
    live.normalizeCityName('Tehran') === 'تهران');
  check('normalizeCityName unknown Latin lowercases («  PaRis » -> «paris»)',
    live.normalizeCityName('  PaRis ') === 'paris');
  check('normalizeCityName empty -> empty',
    live.normalizeCityName('   ') === '');

  for (const form of ['هوای Karaj', 'هوای karaj', 'هوای KARAJ', 'هوای  کرج ']) {
    check(`extractCity(${JSON.stringify(form)}) -> «کرج»`,
      live.extractCity(form) === 'کرج', live.extractCity(form));
  }
  check('extractCity «هوای تهران» -> «تهران» (Persian behaviour unchanged)',
    live.extractCity('هوای تهران') === 'تهران');
  check('extractCity «آب و هوای مشهد چطوره؟» -> «مشهد» (Persian behaviour unchanged)',
    live.extractCity('آب و هوای مشهد چطوره؟') === 'مشهد');
  check('extractCity «هوای تهران چطوره؟» -> «تهران»',
    live.extractCity('هوای تهران چطوره؟') === 'تهران');
  check('extractCity «هوای خرم‌آباد» keeps the Persian name',
    live.extractCity('هوای خرم‌آباد') === 'خرم‌آباد',
    live.extractCity('هوای خرم‌آباد'));

  // --- 5. End to end: Latin city -> same weather as the Persian name ------
  const wLatin = await live.getWeather(live.extractCity('هوای Karaj'), makeStubFetch());
  const wFa = await live.getWeather(live.extractCity('هوای کرج'), makeStubFetch());
  check('getWeather(extractCity «هوای Karaj») resolves to Karaj',
    wLatin.ok === true && wLatin.city === 'Karaj' && wLatin.temperature === 12.5,
    JSON.stringify(wLatin));
  check('Latin and Persian spellings resolve to the SAME city (same coords)',
    wLatin.ok && wFa.ok && wLatin.city === wFa.city
    && JSON.stringify(wLatin) === JSON.stringify(wFa),
    `latin=${JSON.stringify(wLatin)} fa=${JSON.stringify(wFa)}`);

  // --- 6. Gold question via the classifier never becomes a search ---------
  check('classify «طلا چنده؟» is gold, not search',
    live.classifyLiveIntent('طلا چنده؟')?.kind === 'gold');
}

async function runLiveProbe() {
  const gold = await live.getGoldPrice();
  check('probe getGoldPrice (real TGJU)',
    gold.ok === true && Number.isFinite(gold.gram18Toman) && gold.gram18Toman > 0,
    JSON.stringify(gold));
  console.log('  probe gold:', JSON.stringify(gold));
  const dollar = await live.getDollarPrice();
  check('probe getDollarPrice still works (real TGJU)',
    dollar.ok === true && Number.isFinite(dollar.priceToman) && dollar.priceToman > 0,
    JSON.stringify(dollar));
}

(async () => {
  await runStubbed();
  if (process.env.LIVE_PROBE === '1') await runLiveProbe();
  const failed = results.filter((r) => !r.ok);
  console.log(`\nv4.1-live: ${results.length - failed.length}/${results.length} passed`
    + (failed.length ? ` — FAILED: ${failed.map((r) => r.name).join('; ')}` : ' — all pass'));
  process.exit(failed.length ? 1 : 0);
})();
