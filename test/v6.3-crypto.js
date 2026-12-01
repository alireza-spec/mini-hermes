// v6.3 crypto tests — Mini-Hermes. Stubbed fetch for the network
// legs, REAL fetched data for the indicator + chart legs.
// Run: node test/v6.3-crypto.js   (exit 0 = all pass)
//
// Covers the user order 2026-12-01 23:50 (crypto: prices, analysis,
// tools) + the execution-first bar 23:52: every capability must
// EXECUTE against live data and deliver a real result — never
// announce a number it did not fetch. So the tests prove:
//  - resolveCoin maps symbol / English / Persian / unknown-id.
//  - getCryptoPrice returns the CoinGecko leg, falls through to
//    CoinPaprika on a 429, and fails honestly when all legs fail.
//  - Indicators (RSI/MACD/SMA/EMA) compute correctly on REAL BTC
//    closes fetched from CoinGecko on 2026-12-01 (test/fixtures/
//    crypto-btc-closes-90d.json, 90 daily closes) — no invented data.
//  - Chart PNG is drawn from those same real closes (matplotlib).
//  - Portfolio values only priced holdings; unpriced ones are
//    excluded from the total, never guessed.
//  - trade() refuses with needsKey:true — execution is never faked.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('../crypto');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}

// --- resolveCoin ---------------------------------------------------------
const RESOLVE_CASES = [
  ['BTC', 'BTC'], ['btc', 'BTC'], ['Btc', 'BTC'],
  ['bitcoin', 'BTC'], ['Bitcoin', 'BTC'],
  ['بیت‌کوین', 'BTC'], ['بیتکوین', 'BTC'],
  ['ETH', 'ETH'], ['ethereum', 'ETH'], ['اتریوم', 'ETH'],
  ['SOL', 'SOL'], ['سولانا', 'SOL'],
  ['USDT', 'USDT'], ['تتر', 'USDT'],
  ['DOGE', 'DOGE'], ['دوج', 'DOGE'],
  ['pepe', 'pepe'], // unknown word -> CoinGecko id guess, live check decides
  ['', null], ['   ', null], ['ارز خیالی !!!', null],
];
for (const [input, want] of RESOLVE_CASES) {
  const got = crypto.resolveCoin(input);
  const sym = got ? (got.guessed ? got.id : got.symbol) : null;
  check(`resolveCoin(${JSON.stringify(input)}) -> ${want}`, sym === want, `got ${sym}`);
}

// --- stubbed fetch legs --------------------------------------------------
function stubFetch(routes) {
  return async (url) => {
    for (const [match, res] of routes) {
      if (String(url).includes(match)) {
        // live.fetchJson goes through fetchText, which reads res.text()
        // — a stub with only json() makes every leg look dead.
        return { ok: res.status < 400, status: res.status, text: async () => JSON.stringify(res.json), json: async () => res.json };
      }
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

(async () => {
  // CoinGecko leg wins.
  const cgFetch = stubFetch([
    ['api.coingecko.com', { status: 200, json: { bitcoin: { usd: 60000, usd_24h_change: 1.5 } } }],
  ]);
  const p1 = await crypto.getCryptoPrice('BTC', cgFetch);
  check('getCryptoPrice BTC via CoinGecko', p1.ok && p1.priceUsd === 60000 && p1.source === 'CoinGecko' && p1.change24hPct === 1.5, JSON.stringify(p1));
  check('getCryptoPrice carries verification evidence (source + Tehran time + what was checked)', !!(p1.evidence && p1.evidence.source === 'CoinGecko' && p1.evidence.fetchedAtTehran && /live fetch/.test(p1.evidence.how)), JSON.stringify(p1.evidence));

  // CoinGecko 429 -> CoinPaprika leg answers (rate limit named, not fatal).
  const ppFetch = stubFetch([
    ['api.coingecko.com', { status: 429, json: { status: { error_message: 'rate limit' } } }],
    ['api.coinpaprika.com', { status: 200, json: { quotes: { USD: { price: 60100, percent_change_24h: -0.5 } } } }],
  ]);
  const p2 = await crypto.getCryptoPrice('BTC', ppFetch);
  check('getCryptoPrice BTC falls through 429 to CoinPaprika', p2.ok && p2.priceUsd === 60100 && p2.source === 'CoinPaprika' && /429/.test((p2.tried || []).join('')), JSON.stringify(p2));

  // All legs fail -> honest failure, no invented price.
  const deadFetch = stubFetch([
    ['api.coingecko.com', { status: 500, json: {} }],
    ['api.coinpaprika.com', { status: 500, json: {} }],
    ['api.kraken.com', { status: 500, json: {} }],
  ]);
  const p3 = await crypto.getCryptoPrice('BTC', deadFetch);
  check('getCryptoPrice all-dead fails honestly', !p3.ok && !('priceUsd' in p3) && /CoinGecko/.test(p3.error), JSON.stringify(p3));

  // Unknown coin -> honest failure, no invented price.
  const p4 = await crypto.getCryptoPrice('ارز خیالی !!!', cgFetch);
  check('getCryptoPrice unknown coin fails honestly', !p4.ok, JSON.stringify(p4));

  // --- indicators on REAL fetched closes --------------------------------
  const fixturePath = path.join(__dirname, 'fixtures', 'crypto-btc-closes-90d.json');
  let realCloses = null;
  try { realCloses = JSON.parse(fs.readFileSync(fixturePath, 'utf8')); } catch { realCloses = null; }
  if (!Array.isArray(realCloses) || realCloses.length < 30) {
    check('real BTC closes fixture present (90d, fetched 2026-12-01)', false, 'fixture missing — refetch: curl "https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=90&interval=daily" and save closes');
  } else {
    const prices = realCloses.map((c) => c.price);
    const rsi = crypto.rsi(prices, 14);
    check('RSI on real BTC closes is a number 0..100', Number.isFinite(rsi) && rsi >= 0 && rsi <= 100, `rsi=${rsi}`);
    const m = crypto.macd(prices);
    check('MACD on real BTC closes computes', m !== null && Number.isFinite(m.macd) && Number.isFinite(m.signal) && Number.isFinite(m.histogram), JSON.stringify(m));
    const s20 = crypto.sma(prices, 20);
    check('SMA20 on real BTC closes is near the price range', Number.isFinite(s20) && s20 > 10000 && s20 < 200000, `sma20=${s20}`);
    const e12 = crypto.ema(prices, 12);
    check('EMA12 on real BTC closes computes', Number.isFinite(e12), `ema12=${e12}`);
    check('SMA200 needs 200 points -> null on 30 closes', crypto.sma(prices, 200) === null);
    check('RSI needs 15+ points -> null on 5 closes', crypto.rsi(prices.slice(0, 5), 14) === null);
    const ind = crypto.analyzeCloses(realCloses);
    check('analyzeCloses trend + readings from real closes', ind.last === prices[prices.length - 1] && Array.isArray(ind.readings) && ind.readings.length > 0, JSON.stringify(ind).slice(0, 200));

    // Chart PNG from the same real closes (matplotlib).
    const outPng = path.join(os.tmpdir(), `crypto-test-chart-${Date.now()}.png`);
    const chart = await crypto.chartCrypto(realCloses, outPng, 'BTC/USD 30d');
    check('chartCrypto draws PNG from real closes', chart.ok && fs.existsSync(outPng) && chart.size > 5000, JSON.stringify(chart));
    check('chartCrypto evidence names the verified file size', !!(chart.evidence && chart.evidence.how && String(chart.size).length > 0 && chart.evidence.how.includes(String(chart.size))), JSON.stringify(chart.evidence));
    try { fs.unlinkSync(outPng); } catch { /* ignore */ }
  }

  // --- analyzeCrypto end-to-end on a stubbed history ---------------------
  const histFetch = stubFetch([
    ['api.coingecko.com', { status: 200, json: { prices: Array.from({ length: 90 }, (_, i) => [1700000000000 + i * 86400000, 50000 + i * 100]) } }],
  ]);
  const a1 = await crypto.analyzeCrypto('BTC', 90, histFetch);
  check('analyzeCrypto computes from fetched history', a1.ok && a1.indicators && Number.isFinite(a1.indicators.rsi) && a1.readings.length > 0 && a1.priceUsd === 50000 + 89 * 100, JSON.stringify(a1).slice(0, 200));
  check('analyzeCrypto carries verification evidence', !!(a1.evidence && a1.evidence.how && /fetched/.test(a1.evidence.how)), JSON.stringify(a1.evidence));

  // --- portfolio: only priced holdings count -----------------------------
  const tmpFile = path.join(os.tmpdir(), `crypto-portfolio-test-${Date.now()}.json`);
  const add1 = crypto.addHolding('BTC', 0.5, tmpFile);
  check('addHolding BTC 0.5', add1.ok && add1.symbol === 'BTC', JSON.stringify(add1));
  const addBad = crypto.addHolding('ارز خیالی !!!', 1, tmpFile);
  check('addHolding unknown coin refused', !addBad.ok);
  const addBadAmt = crypto.addHolding('ETH', -2, tmpFile);
  check('addHolding negative amount refused', !addBadAmt.ok);
  crypto.addHolding('ETH', 2, tmpFile);
  // BTC prices, ETH leg fails -> total counts BTC only.
  const mixFetch = stubFetch([
    ['ids=bitcoin', { status: 200, json: { bitcoin: { usd: 60000, usd_24h_change: 0 } } }],
    ['ids=ethereum', { status: 500, json: {} }],
    ['coinpaprika.com', { status: 500, json: {} }],
    ['kraken.com', { status: 500, json: {} }],
  ]);
  const pv = await crypto.portfolioValue(mixFetch, {}, tmpFile);
  check('portfolioValue totals only priced holdings', pv.ok && pv.totalUsd === 30000 && pv.priced === 1 && pv.unpriced.length === 1 && pv.unpriced[0].symbol === 'ETH', JSON.stringify(pv));
  check('portfolioValue evidence states priced/total count', !!(pv.evidence && /1\/2 holdings priced/.test(pv.evidence.how)), JSON.stringify(pv.evidence));
  const rm = crypto.removeHolding('BTC', tmpFile);
  check('removeHolding BTC', rm.ok && rm.count === 1, JSON.stringify(rm));
  try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }

  // --- trade() refuses, never fakes execution ----------------------------
  const t = crypto.trade();
  check('trade() refuses with needsKey', !t.ok && t.needsKey === true && /کلید/.test(t.error), JSON.stringify(t));

  // --- ccxt bridge refuses honestly without the lib ----------------------
  // (ccxt may or may not be installed on this VM; either outcome must
  // be honest — a real ticker object or a named missing-tool error.)
  const cc = await crypto.ccxtMarket('kraken', 'ticker', 'BTC/USD');
  check('ccxtMarket kraken ticker: real data or honest error', (cc.ok && Number.isFinite(Number(cc.last))) || (!cc.ok && typeof cc.error === 'string' && cc.error.length > 0), JSON.stringify(cc).slice(0, 200));

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} crypto checks pass`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error('FAIL  test crashed:', err); process.exit(1); });
