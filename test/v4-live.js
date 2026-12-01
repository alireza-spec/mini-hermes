// v4 live-data tests — Mini-Hermes. STUBBED fetch only, no real network.
// Run: node test/v4-live.js   (exit 0 = all pass)
// Live probe (real network, opt-in only): LIVE_PROBE=1 node test/v4-live.js
//
// Covers the v3 defect (user phone test 2026-12-01): typing «کرج» or
// «آب و هوای کرج» failed because Open-Meteo geocoding with the Persian
// name + language=fa returns nothing for Karaj. The stub reproduces
// exactly that: Persian names return no results from Open-Meteo, so
// the chain must resolve Karaj through the alias table.
// Also covers: Nominatim fallback path, unknown place -> specific
// error naming what was tried, currency USD/EUR/دلار/یورو via stubbed
// er-api, unknown currency -> specific error, TGJU failure -> specific
// error, er-api failure -> specific error.
'use strict';

const live = require('../live');
const currency = require('../currency');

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

// Stub fetch. Routes by host/path; every branch is deliberate:
// - Open-Meteo geocoding: Persian names return NO results (the v3 bug).
//   Latin names return a result; unknown Latin names return none.
// - Nominatim: knows «پاریس» (Paris) and «ایکس‌ویلو» (Xyzville, a place
//   Open-Meteo does not know at all — exercises the Nominatim-coords
//   last resort); everything else returns [].
// - Forecast: fixed current conditions.
// - er-api: fixed rates. TGJU: fixed daily table (close 2,950,000 ریال).
function makeStubFetch(opts = {}) {
  return async (url) => {
    const u = new URL(url);
    if (u.hostname.includes('geocoding-api.open-meteo.com')) {
      const name = u.searchParams.get('name');
      let results = [];
      if (name === 'Karaj') {
        results = [{ latitude: 35.84, longitude: 50.96, name: 'Karaj', country: 'Iran' }];
      } else if (name === 'Tehran') {
        results = [{ latitude: 35.69, longitude: 51.42, name: 'Tehran', country: 'Iran' }];
      } else if (name === 'Paris') {
        results = [{ latitude: 48.85, longitude: 2.35, name: 'Paris', country: 'France' }];
      }
      // Any Persian name (کرج، تهران، پاریس، ...) -> [] : the v3 defect.
      return jsonRes({ results });
    }
    if (u.hostname.includes('nominatim.openstreetmap.org')) {
      const q = u.searchParams.get('q');
      if (q === 'پاریس') {
        return jsonRes([{
          display_name: 'Paris, France', name: 'Paris',
          lat: '48.8566', lon: '2.3522', type: 'city', category: 'place',
        }]);
      }
      if (q === 'ایکس‌ویلو') {
        return jsonRes([{
          display_name: 'Xyzville, Nowhere', name: 'Xyzville',
          lat: '12.34', lon: '56.78', type: 'city', category: 'place',
        }]);
      }
      return jsonRes([]);
    }
    if (u.hostname.includes('api.open-meteo.com')) {
      return jsonRes({
        current: {
          time: '2026-12-01T04:45', temperature_2m: 7.7,
          relative_humidity_2m: 80, weather_code: 61, wind_speed_10m: 4.3,
        },
      });
    }
    if (u.hostname.includes('open.er-api.com')) {
      if (opts.failErApi) return jsonRes({ error: 'boom' }, 500);
      return jsonRes({
        result: 'success', base_code: 'USD',
        time_last_update_utc: '2026-12-01T00:00:00+00:00',
        rates: {
          USD: 1, EUR: 0.92, GBP: 0.79, AED: 3.6725, TRY: 34.5,
          JPY: 150.25, CHF: 0.88, IRR: 420000, CNY: 7.2,
        },
      });
    }
    if (u.hostname.includes('api.tgju.org')) {
      if (opts.failTgju) return jsonRes({ error: 'boom' }, 500);
      return jsonRes({
        data: [[2997650, 2950000, 3000000, 2950000, 39700, '1.35%', '2026-11-30', '1405-09-09']],
      });
    }
    return jsonRes({}, 404);
  };
}

async function runStubbed() {
  const stub = makeStubFetch();

  // --- geocodePlace chain ---
  const karaj = await live.geocodePlace('کرج', stub);
  check('v4 geocodePlace «کرج» -> resolves via alias chain (lat ~35.84, Open-Meteo)',
    karaj.ok && Math.abs(karaj.lat - 35.84) < 0.01 && Math.abs(karaj.lon - 50.96) < 0.01
    && karaj.source === 'Open-Meteo' && karaj.name === 'Karaj',
    JSON.stringify(karaj));

  const tehran = await live.geocodePlace('تهران', stub);
  check('v4 geocodePlace «تهران» -> resolves via Open-Meteo fa (first step)',
    tehran.ok && tehran.name === 'Tehran' && tehran.source === 'Open-Meteo',
    JSON.stringify(tehran));

  const paris = await live.geocodePlace('پاریس', stub);
  check('v4 geocodePlace «پاریس» -> Nominatim fallback, then Open-Meteo with Latin name',
    paris.ok && paris.name === 'Paris' && Math.abs(paris.lat - 48.85) < 0.01,
    JSON.stringify(paris));

  const xyz = await live.geocodePlace('ایکس‌ویلو', stub);
  check('v4 geocodePlace «ایکس‌ویلو» -> Nominatim coords last resort (Open-Meteo does not know it)',
    xyz.ok && xyz.source === 'Nominatim'
    && Math.abs(xyz.lat - 12.34) < 0.01 && Math.abs(xyz.lon - 56.78) < 0.01,
    JSON.stringify(xyz));

  const unknown = await live.geocodePlace('زززززز', stub);
  check('v4 geocodePlace unknown place -> specific error naming what was tried (Open-Meteo + Nominatim)',
    !unknown.ok && /Open-Meteo/.test(unknown.error || '') && /Nominatim/.test(unknown.error || '')
    && !/پیدا نشد یا سرویس/.test(unknown.error || ''),
    JSON.stringify(unknown));

  const empty = await live.geocodePlace('', stub);
  check('v4 geocodePlace empty name -> specific error, no fetch',
    !empty.ok && /نام مکان/.test(empty.error || ''), JSON.stringify(empty));

  // --- getWeather (the user-reported defect, end to end) ---
  const wKaraj = await live.getWeather('کرج', stub);
  check('v4 getWeather «کرج» (REGRESSION) -> 7.7°C, code 61, city Karaj',
    wKaraj.ok && wKaraj.temperature === 7.7 && wKaraj.code === 61 && wKaraj.city === 'Karaj',
    JSON.stringify(wKaraj));

  const wTehran = await live.getWeather('تهران', stub);
  check('v4 getWeather «تهران» -> still works, 7.7°C',
    wTehran.ok && wTehran.temperature === 7.7 && wTehran.city === 'Tehran',
    JSON.stringify(wTehran));

  const wUnknown = await live.getWeather('زززززز', stub);
  check('v4 getWeather unknown place -> specific error, never a bare generic error',
    !wUnknown.ok && /Nominatim/.test(wUnknown.error || '') && /زززززز/.test(wUnknown.error || ''),
    JSON.stringify(wUnknown));

  // --- currency ---
  const usd = await currency.getCurrencyRate('USD', stub);
  check('v4 currency USD -> rateVsUSD 1, rateVsIRR = TGJU close 2,950,000, NOT computed',
    usd.ok && usd.rateVsUSD === 1 && usd.rateVsIRR === 2950000 && usd.computed === false
    && /TGJU/.test(usd.source || ''),
    JSON.stringify(usd));

  const eur = await currency.getCurrencyRate('EUR', stub);
  check('v4 currency EUR -> rateVsUSD 0.92, rateVsIRR = TGJU close / 0.92, computed + labelled',
    eur.ok && eur.rateVsUSD === 0.92
    && Math.abs(eur.rateVsIRR - 2950000 / 0.92) < 1 && eur.computed === true
    && /محاسبه‌شده/.test(eur.source || ''),
    JSON.stringify(eur));

  const dollarFa = await currency.getCurrencyRate('دلار', stub);
  check('v4 currency «دلار» -> resolves to USD with TGJU market price',
    dollarFa.ok && dollarFa.code === 'USD' && dollarFa.rateVsIRR === 2950000,
    JSON.stringify(dollarFa));

  const euroFa = await currency.getCurrencyRate('یورو', stub);
  check('v4 currency «یورو» -> resolves to EUR, computed cross-rate',
    euroFa.ok && euroFa.code === 'EUR' && euroFa.computed === true,
    JSON.stringify(euroFa));

  const toman = await currency.getCurrencyRate('تومان', stub);
  check('v4 currency «تومان» -> IRR unit TOMAN, 1 تومان = 0.1 rateVsIRR',
    toman.ok && toman.code === 'IRR' && toman.unit === 'TOMAN' && toman.rateVsIRR === 0.1,
    JSON.stringify(toman));

  const unknownCur = await currency.getCurrencyRate('ارز خیالی', stub);
  check('v4 currency unknown -> specific error naming the input',
    !unknownCur.ok && /ارز خیالی/.test(unknownCur.error || '') && /شناخته‌شده/.test(unknownCur.error || ''),
    JSON.stringify(unknownCur));

  const notListed = await currency.getCurrencyRate('XXX', stub);
  check('v4 currency XXX (valid code, not in er-api rates) -> specific error naming the code',
    !notListed.ok && /XXX/.test(notListed.error || ''),
    JSON.stringify(notListed));

  const tgjuFail = await currency.getCurrencyRate('EUR', makeStubFetch({ failTgju: true }));
  check('v4 currency TGJU failure -> specific error naming TGJU, no invented IRR price',
    !tgjuFail.ok && /TGJU/.test(tgjuFail.error || ''),
    JSON.stringify(tgjuFail));

  const erFail = await currency.getCurrencyRate('EUR', makeStubFetch({ failErApi: true }));
  check('v4 currency er-api failure -> specific error naming er-api.org',
    !erFail.ok && /er-api/.test(erFail.error || ''),
    JSON.stringify(erFail));

  check('v4 CURRENCY_NAMES map exported (44 currencies, USD/EUR/IRR present)',
    currency.CURRENCY_NAMES && currency.CURRENCY_NAMES.USD
    && currency.CURRENCY_NAMES.EUR && currency.CURRENCY_NAMES.IRR
    && Object.keys(currency.CURRENCY_NAMES).length >= 40,
    `count=${Object.keys(currency.CURRENCY_NAMES || {}).length}`);
}

async function runLiveProbe() {
  console.log('\n--- LIVE PROBE (real network, LIVE_PROBE=1) ---');
  const pKaraj = await live.geocodePlace('کرج');
  check('probe geocodePlace «کرج» (real Open-Meteo/Nominatim)',
    pKaraj.ok && Number.isFinite(pKaraj.lat), JSON.stringify(pKaraj));
  const pWeather = await live.getWeather('کرج');
  check('probe getWeather «کرج» (real forecast)',
    pWeather.ok && Number.isFinite(pWeather.temperature), JSON.stringify(pWeather));
  const pEur = await currency.getCurrencyRate('EUR');
  check('probe getCurrencyRate EUR (real er-api + TGJU)',
    pEur.ok && Number.isFinite(pEur.rateVsIRR) && pEur.rateVsIRR > 0, JSON.stringify(pEur));
  const pDollar = await currency.getCurrencyRate('دلار');
  check('probe getCurrencyRate «دلار» (real TGJU)',
    pDollar.ok && pDollar.code === 'USD' && pDollar.rateVsIRR > 0, JSON.stringify(pDollar));
}

(async () => {
  await runStubbed();
  if (process.env.LIVE_PROBE === '1') await runLiveProbe();
  const failed = results.filter((r) => !r.ok);
  console.log(`\nv4-live: ${results.length - failed.length}/${results.length} passed`
    + (failed.length ? ` — FAILED: ${failed.map((r) => r.name).join('; ')}` : ' — all pass'));
  process.exit(failed.length ? 1 : 0);
})();
