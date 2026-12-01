// v4.1 currency input tests — Mini-Hermes. STUBBED fetch only, no real network.
// Run: node test/v4.1-currency.js   (exit 0 = all pass)
//
// Covers the v4.1 defect (user phone test 2026-12-01): the bot asked
// «کدوم ارز؟», «USD» worked, «Eur» had to work too — and every other
// written form: Persian name, English name, code in any case, symbol,
// trailing punctuation, extra whitespace. resolveCurrency normalizes
// before lookup; getCurrencyRate resolves via resolveCurrency first,
// so its pricing behavior is unchanged.
'use strict';

const currency = require('../currency');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}

// --- resolveCurrency: table-driven, every required form ---
const RESOLVE_CASES = [
  // Required by the task, verbatim.
  ['دلار', 'USD'], ['usd', 'USD'], ['Usd', 'USD'], ['USD', 'USD'],
  ['dollar', 'USD'], ['Dollar', 'USD'],
  ['Eur', 'EUR'], ['eur', 'EUR'], ['یورو', 'EUR'],
  ['$', 'USD'], ['€', 'EUR'],
  ['پوند', 'GBP'], ['درهم', 'AED'],
  ['xyzqq', null],
  // Rest of the synonym table from the task.
  ['پوند', 'GBP'], ['pound', 'GBP'], ['£', 'GBP'], ['gbp', 'GBP'],
  ['درهم', 'AED'], ['dirham', 'AED'], ['aed', 'AED'],
  ['لیر ترکیه', 'TRY'], ['lira', 'TRY'], ['try', 'TRY'],
  ['ریال عربستان', 'SAR'], ['riyal', 'SAR'], ['sar', 'SAR'],
  ['تومان', 'IRR'], ['ریال', 'IRR'], ['irr', 'IRR'],
  ['ین', 'JPY'], ['yen', 'JPY'], ['jpy', 'JPY'],
  ['یوان', 'CNY'], ['yuan', 'CNY'], ['cny', 'CNY'],
  ['روبل', 'RUB'], ['ruble', 'RUB'], ['rub', 'RUB'],
  ['فرانک', 'CHF'], ['franc', 'CHF'], ['chf', 'CHF'],
  ['دلار کانادا', 'CAD'], ['cad', 'CAD'],
  ['دلار استرالیا', 'AUD'], ['aud', 'AUD'],
  ['روپیه', 'INR'], ['rupee', 'INR'], ['inr', 'INR'],
  // Full names already in CURRENCY_NAMES, in any case / spacing.
  ['US Dollar', 'USD'], ['us dollar', 'USD'], ['دلار آمریکا', 'USD'],
  ['Euro', 'EUR'], ['British Pound', 'GBP'], ['Turkish Lira', 'TRY'],
  // Normalization: trailing ؟?.,! , surrounding + collapsed whitespace.
  ['دلار؟', 'USD'], ['Eur.', 'EUR'], ['dollar!', 'USD'], ['یورو؟', 'EUR'],
  ['  usd  ', 'USD'], ['us  dollar', 'USD'], ['دلار   آمریکا', 'USD'],
  // Plurals + extra spellings/symbols.
  ['dollars', 'USD'], ['euros', 'EUR'], ['pounds', 'GBP'],
  ['sterling', 'GBP'], ['rouble', 'RUB'], ['¥', 'JPY'], ['₹', 'INR'],
  // Unknown / empty stays falsy.
  ['', null], ['   ', null], ['ارز خیالی', null], ['xyzqq', null],
  ['qqqq', null], ['12345', null],
];

for (const [input, want] of RESOLVE_CASES) {
  const got = currency.resolveCurrency(input);
  const code = got ? got.code : null;
  check(`resolveCurrency(${JSON.stringify(input)}) -> ${want}`, code === want,
    `got ${code}`);
}

// تومان keeps its TOMAN unit (1 تومان = 10 ریال) — the IRR handling.
const toman = currency.resolveCurrency('تومان');
check('resolveCurrency("تومان") keeps unit TOMAN',
  toman && toman.code === 'IRR' && toman.unit === 'TOMAN', JSON.stringify(toman));
const tomanQ = currency.resolveCurrency('تومان؟');
check('resolveCurrency("تومان؟") keeps unit TOMAN',
  tomanQ && tomanQ.code === 'IRR' && tomanQ.unit === 'TOMAN', JSON.stringify(tomanQ));

// --- getCurrencyRate end-to-end with a stub fetch ---
function jsonRes(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => '' },
    text: async () => JSON.stringify(obj),
    json: async () => obj,
  };
}

// Same stub shape as test/v4-live.js: fixed er-api rates, TGJU daily
// table with close 2,950,000 ریال.
function makeStubFetch() {
  return async (url) => {
    const u = new URL(url);
    if (u.hostname.includes('open.er-api.com')) {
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
      return jsonRes({
        data: [[2997650, 2950000, 3000000, 2950000, 39700, '1.35%', '2026-11-30', '1405-09-09']],
      });
    }
    return jsonRes({}, 404);
  };
}

async function run() {
  const stub = makeStubFetch();

  // The reported case: 'Eur' typed after «کدوم ارز؟» must price EUR.
  const eur = await currency.getCurrencyRate('Eur', stub);
  check('getCurrencyRate("Eur") end-to-end -> EUR cross-rate (computed)',
    eur.ok && eur.code === 'EUR' && eur.computed === true
    && Math.abs(eur.rateVsUSD - 0.92) < 1e-9
    && Math.abs(eur.rateVsIRR - 2950000 / 0.92) < 1,
    JSON.stringify(eur));

  // Same through other written forms of the same currency.
  const eurFa = await currency.getCurrencyRate('یورو', stub);
  check('getCurrencyRate("یورو") -> same EUR rate',
    eurFa.ok && eurFa.code === 'EUR' && eurFa.rateVsIRR === eur.rateVsIRR,
    JSON.stringify(eurFa));
  const usdSym = await currency.getCurrencyRate('$', stub);
  check('getCurrencyRate("$") -> USD direct TGJU price (not computed)',
    usdSym.ok && usdSym.code === 'USD' && usdSym.computed === false
    && usdSym.rateVsIRR === 2950000,
    JSON.stringify(usdSym));
  const gbp = await currency.getCurrencyRate('pound', stub);
  check('getCurrencyRate("pound") -> GBP cross-rate',
    gbp.ok && gbp.code === 'GBP' && Math.abs(gbp.rateVsUSD - 0.79) < 1e-9,
    JSON.stringify(gbp));
  const tomanRate = await currency.getCurrencyRate('تومان', stub);
  check('getCurrencyRate("تومان") -> IRR, unit TOMAN, 0.1 rial per unit',
    tomanRate.ok && tomanRate.code === 'IRR' && tomanRate.unit === 'TOMAN'
    && tomanRate.rateVsIRR === 0.1,
    JSON.stringify(tomanRate));

  // Unknown input still fails with a specific error, no fetch made.
  const unknown = await currency.getCurrencyRate('xyzqq', stub);
  check('getCurrencyRate("xyzqq") -> ok:false, names the input',
    !unknown.ok && unknown.error.includes('xyzqq'), JSON.stringify(unknown));

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}

run().catch((err) => {
  console.error('FAIL  harness error:', err);
  process.exit(1);
});
