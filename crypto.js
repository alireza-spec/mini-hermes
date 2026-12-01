// crypto.js — Mini-Hermes v6.3 CRYPTO section.
//
// EXECUTION-FIRST (user order 2026-12-01 23:52): every function below
// EXECUTES against live data and returns a real, fetched-and-computed
// result — a price that was actually fetched, an indicator actually
// computed from fetched closes, a portfolio value actually priced.
// Nothing here announces a number it did not fetch. A failed fetch
// returns { ok:false, error } naming the source — never a guessed
// price, never a stale number presented as current.
//
// Live-price chain (all keyless, probed from this VM 2026-12-01):
//   1. CoinGecko free API — simple/price + market_chart. VERIFIED:
//      HTTP 200, BTC $60,487 / ETH $1,684.92 at probe time; 30d chart
//      HTTP 200 with real closes. Free tier ~10-30 calls/min — a 429
//      is reported plainly and the chain moves on.
//   2. CoinPaprika free API — /v1/tickers/<id>. VERIFIED: HTTP 200,
//      BTC $60,555.94, live timestamp in the body. No key.
//   3. Kraken public API — /0/public/Ticker. VERIFIED: HTTP 200,
//      BTC $60,565.60. No key.
//   Binance public API is NOT in the chain: it answers HTTP 451
//   "Service unavailable from a restricted location" from this VM
//   (geo-block, proven 2026-12-01, ticker + klines both 451) — a
//   source that returns a legal notice instead of a price is not a
//   fallback. If the codespace egress differs, re-probe before
//   adding it back; until then the bot says so plainly.
//
// Indicators: PURE JS, zero dependencies. ta-lib was NOT used on
// purpose — it is a C library (heavy build, ~MBs + compiler at
// install) and every indicator here is a dozen lines of arithmetic.
// No Python TA library is needed either (pandas_ta / ta-lib both
// absent locally; nothing to install for analysis).
//
// Chart PNG: cryptochart.py (matplotlib, already installed by the
// DOC-LIBS section of setup-media-tools.sh — no new install). The
// chart is drawn ONLY from closes actually fetched by
// getCryptoHistory; a chart with no fetched data is refused.
//
// Portfolio: local JSON holdings file (crypto-portfolio.local.json,
// gitignored — same pattern as memory.local.json). Values are
// refreshed from live prices ONLY. A holding whose price cannot be
// fetched is listed with its error and excluded from the total —
// the total never contains an invented price.
//
// Trading EXECUTION: NOT wired and never faked. Placing an order
// needs an exchange API key, and no key is ever stored or passed
// here (keys come from the user through the bot's own credential
// flow, if ever). trade() refuses plainly with needsKey:true and
// names exactly what is missing. Market data via ccxt is public
// only — crypto-ccxt.py takes no key arguments at all.
//
// Disk guard (user order 2026-12-01, Altare lesson — the box died
// at 100% disk): this module adds NO new install except ccxt
// (pure Python; exact installed size is printed by the setup
// script's du line at install time — it could NOT be measured on
// this VM because the local `pip install ccxt` failed, see the
// setup script comment; expect tens of MB, not GB). Indicators are
// pure JS (0 MB), the chart uses the already-installed matplotlib
// (0 MB new).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const { fetchJson, tehranNow, tehranDate } = require('./live');

const CG_BASE = process.env.CRYPTO_COINGECKO_BASE || 'https://api.coingecko.com/api/v3';
const PAPRIKA_BASE = process.env.CRYPTO_PAPRIKA_BASE || 'https://api.coinpaprika.com/v1';
const KRAKEN_BASE = process.env.CRYPTO_KRAKEN_BASE || 'https://api.kraken.com/0/public';
const CRYPTOCHART = path.join(__dirname, 'cryptochart.py');
const CCXT_TOOL = path.join(__dirname, 'crypto-ccxt.py');
const PYTHON = process.env.CHARTSTOOL_PYTHON || 'python3';
const PORTFOLIO_FILE = process.env.CRYPTO_PORTFOLIO_FILE
  || path.join(__dirname, 'crypto-portfolio.local.json');

// HONESTY RULE (user order 2026-12-01 00:08 — «الکی چیزی نگن که
// کاری انجام داده درحالی که انجام نداده یا ثابت نکرده»): the bot
// must NEVER say something was done when it was not done or not
// proven. Every result below therefore carries an `evidence` block
// — what source the number came from, at what Tehran time, and
// exactly what was checked — as part of the reply, not as an
// afterthought. A result without a successful live fetch has no
// price in it at all: it is { ok:false, error } naming the failed
// sources. Verification evidence is never invented either: the
// `fetchedAt` stamp is taken at fetch time, and the chart's file
// size comes from fs.statSync on the real file.
function evidence(source, how) {
  return { source, fetchedAtTehran: `${tehranDate()} ${tehranNow()}`, how };
}

// Coin table: CoinGecko id + CoinPaprika id + Kraken pair. Only coins
// listed here get the Paprika/Kraken fallbacks; any other coin still
// works through CoinGecko by id (resolveCoin treats an unknown
// lowercase word as a CoinGecko id guess — the live check decides).
const COINS = {
  BTC: { id: 'bitcoin', paprika: 'btc-bitcoin', kraken: 'XXBTZUSD', fa: 'بیت‌کوین', en: 'Bitcoin' },
  ETH: { id: 'ethereum', paprika: 'eth-ethereum', kraken: 'XETHZUSD', fa: 'اتریوم', en: 'Ethereum' },
  USDT: { id: 'tether', paprika: 'usdt-tether', kraken: 'USDTZUSD', fa: 'تتر', en: 'Tether' },
  BNB: { id: 'binancecoin', paprika: 'bnb-binance-coin', kraken: 'BNBUSD', fa: 'بایننس‌کوین', en: 'BNB' },
  XRP: { id: 'ripple', paprika: 'xrp-xrp', kraken: 'XXRPZUSD', fa: 'ریپل', en: 'XRP' },
  SOL: { id: 'solana', paprika: 'sol-solana', kraken: 'SOLUSD', fa: 'سولانا', en: 'Solana' },
  DOGE: { id: 'dogecoin', paprika: 'doge-dogecoin', kraken: 'XDGUSD', fa: 'دوج‌کوین', en: 'Dogecoin' },
  ADA: { id: 'cardano', paprika: 'ada-cardano', kraken: 'ADAUSD', fa: 'کاردانو', en: 'Cardano' },
  TRX: { id: 'tron', paprika: 'trx-tron', kraken: 'TRXUSD', fa: 'ترون', en: 'TRON' },
  AVAX: { id: 'avalanche-2', paprika: 'avax-avalanche', kraken: 'AVAXUSD', fa: 'آوالانچ', en: 'Avalanche' },
  LINK: { id: 'chainlink', paprika: 'link-chainlink', kraken: 'LINKUSD', fa: 'چین‌لینک', en: 'Chainlink' },
  DOT: { id: 'polkadot', paprika: 'dot-polkadot', kraken: 'DOTUSD', fa: 'پولکادات', en: 'Polkadot' },
  LTC: { id: 'litecoin', paprika: 'ltc-litecoin', kraken: 'XLTCZUSD', fa: 'لایت‌کوین', en: 'Litecoin' },
  UNI: { id: 'uniswap', paprika: 'uni-uniswap', kraken: 'UNIUSD', fa: 'یونی‌سواپ', en: 'Uniswap' },
  ATOM: { id: 'cosmos', paprika: 'atom-cosmos', kraken: 'ATOMUSD', fa: 'کازماس', en: 'Cosmos' },
  NEAR: { id: 'near', paprika: 'near-near-protocol', kraken: 'NEARUSD', fa: 'نیر', en: 'NEAR Protocol' },
  TON: { id: 'the-open-network', paprika: 'ton-toncoin', kraken: 'TONUSD', fa: 'تون‌کوین', en: 'Toncoin' },
  SHIB: { id: 'shiba-inu', paprika: 'shib-shiba-inu', kraken: 'SHIBUSD', fa: 'شیبا', en: 'Shiba Inu' },
  ARB: { id: 'arbitrum', paprika: 'arb-arbitrum', kraken: 'ARBUSD', fa: 'آربیتروم', en: 'Arbitrum' },
  OP: { id: 'optimism', paprika: 'op-optimism-ethereum', kraken: 'OPUSD', fa: 'اپتیمیسم', en: 'Optimism' },
};

const FA_COIN_ALIASES = {
  'بیتکوین': 'BTC', 'بیت‌کوین': 'BTC', 'بیت': 'BTC',
  'اتریوم': 'ETH', 'اتر': 'ETH',
  'تتر': 'USDT', 'دلاردیجیتال': 'USDT',
  'بایننسکوین': 'BNB', 'بیانبی': 'BNB',
  'ریپل': 'XRP', 'دوجکوین': 'DOGE', 'دوج': 'DOGE',
  'کاردانو': 'ADA', 'سولانا': 'SOL', 'ترون': 'TRX',
  'آوالانچ': 'AVAX', 'چینلینک': 'LINK', 'پولکادات': 'DOT',
  'لایتکوین': 'LTC', 'یونیسواپ': 'UNI', 'کازماس': 'ATOM',
  'نیر': 'NEAR', 'تونکوین': 'TON', 'تون': 'TON',
  'شیبا': 'SHIB', 'آربیتروم': 'ARB', 'اپتیمیسم': 'OP',
};

function normalizeCoinQuery(q) {
  return String(q || '').trim().toLowerCase()
    .replace(/[؟?.,!]+$/g, '').trim().replace(/\s+/g, ' ').trim();
}

// Resolve a user word to a coin: symbol (any case), English name,
// Persian name, or a CoinGecko id guess for anything else. Returns
// { symbol, id, paprika, kraken, fa, en, guessed } or null.
function resolveCoin(query) {
  const nq = normalizeCoinQuery(query);
  if (!nq) return null;
  const upper = nq.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (COINS[upper]) return { symbol: upper, ...COINS[upper], guessed: false };
  for (const [sym, c] of Object.entries(COINS)) {
    if (c.en.toLowerCase() === nq) return { symbol: sym, ...c, guessed: false };
  }
  const faKey = nq.replace(/[\s‌]+/g, '');
  if (FA_COIN_ALIASES[nq] || FA_COIN_ALIASES[faKey]) {
    const sym = FA_COIN_ALIASES[nq] || FA_COIN_ALIASES[faKey];
    return { symbol: sym, ...COINS[sym], guessed: false };
  }
  // Unknown word: try it as a CoinGecko id (e.g. "pepe", "fetch-ai").
  // The live check decides — an unknown id fails with a named error.
  if (/^[a-z0-9][a-z0-9-]{1,60}$/.test(nq)) {
    return { symbol: upper || nq.toUpperCase(), id: nq, paprika: null, kraken: null, fa: nq, en: nq, guessed: true };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Live price — CoinGecko -> CoinPaprika -> Kraken. Every leg is tried
// in order; the first leg that returns a real number wins. A 429 from
// CoinGecko is named in `tried` (free-tier limit) instead of failing
// the whole call: the next source answers instead.
// ---------------------------------------------------------------------------
async function getCryptoPrice(query, fetchImpl = fetch, opts = {}) {
  const coin = resolveCoin(query);
  if (!coin) {
    return { ok: false, error: `ارز «${String(query || '').trim()}» شناخته نشد؛ نماد (مثل BTC) یا نام فارسی (مثل بیت‌کوین) را بگو.`, source: 'CoinGecko' };
  }
  const tried = [];
  const stamp = { time: tehranNow(), date: tehranDate() };

  // Leg 1: CoinGecko simple/price (free, no key).
  const cg = await fetchJson(`${CG_BASE}/simple/price?ids=${encodeURIComponent(coin.id)}&vs_currencies=usd&include_24hr_change=true`, fetchImpl, opts.timeoutMs);
  if (cg.ok && cg.json && cg.json[coin.id] && Number.isFinite(Number(cg.json[coin.id].usd))) {
    return {
      ok: true, kind: 'crypto-price', symbol: coin.symbol, nameFa: coin.fa, nameEn: coin.en,
      priceUsd: Number(cg.json[coin.id].usd),
      change24hPct: Number.isFinite(Number(cg.json[coin.id].usd_24h_change)) ? Number(cg.json[coin.id].usd_24h_change) : null,
      source: 'CoinGecko', tried,
      evidence: evidence('CoinGecko', `simple/price returned ${Number(cg.json[coin.id].usd)} USD for ${coin.id} — live fetch, not memory`),
      ...stamp,
    };
  }
  tried.push(`CoinGecko: ${cg.status === 429 ? 'محدودیت نرخ (HTTP 429 — سقف رایگان)' : cg.status ? `HTTP ${cg.status}` : 'جواب نداد'}`);

  // Leg 2: CoinPaprika ticker (free, no key; known coins only).
  if (coin.paprika) {
    const pp = await fetchJson(`${PAPRIKA_BASE}/tickers/${coin.paprika}`, fetchImpl, opts.timeoutMs);
    const price = pp.ok && pp.json && pp.json.quotes && pp.json.quotes.USD && Number(pp.json.quotes.USD.price);
    if (Number.isFinite(price) && price > 0) {
      return {
        ok: true, kind: 'crypto-price', symbol: coin.symbol, nameFa: coin.fa, nameEn: coin.en,
        priceUsd: price,
        change24hPct: Number.isFinite(Number(pp.json.quotes.USD.percent_change_24h)) ? Number(pp.json.quotes.USD.percent_change_24h) : null,
        source: 'CoinPaprika', tried,
        evidence: evidence('CoinPaprika', `tickers/${coin.paprika} returned ${price} USD — live fetch, not memory`),
        ...stamp,
      };
    }
    tried.push(`CoinPaprika: ${pp.status ? `HTTP ${pp.status}` : 'جواب نداد'}`);
  }

  // Leg 3: Kraken public ticker (free, no key; known coins only).
  if (coin.kraken) {
    const kr = await fetchJson(`${KRAKEN_BASE}/Ticker?pair=${coin.kraken}`, fetchImpl, opts.timeoutMs);
    const pair = kr.ok && kr.json && kr.json.result && Object.values(kr.json.result)[0];
    const price = pair && pair.c && Number(pair.c[0]);
    if (Number.isFinite(price) && price > 0) {
      return {
        ok: true, kind: 'crypto-price', symbol: coin.symbol, nameFa: coin.fa, nameEn: coin.en,
        priceUsd: price, change24hPct: null,
        source: 'Kraken', tried, note: 'کراکن تغییر ۲۴ ساعته نمی‌دهد؛ فقط قیمت لحظه‌ای.',
        evidence: evidence('Kraken', `public Ticker returned ${price} USD for ${coin.kraken} — live fetch, not memory`),
        ...stamp,
      };
    }
    tried.push(`Kraken: ${kr.status ? `HTTP ${kr.status}` : 'جواب نداد'}`);
  }

  return {
    ok: false, symbol: coin.symbol, nameFa: coin.fa,
    error: `قیمت زنده‌ی «${coin.fa}» از هیچ منبعی خوانده نشد (${tried.join('؛ ')})؛ قیمت حدس زده نمی‌شود.`,
    source: 'CoinGecko + CoinPaprika + Kraken', tried, ...stamp,
  };
}

// ---------------------------------------------------------------------------
// Price history — CoinGecko market_chart first, Kraken OHLC fallback.
// Returns closes as [{ t: msEpoch, price }] plus the source.
// ---------------------------------------------------------------------------
async function getCryptoHistory(query, days = 30, fetchImpl = fetch, opts = {}) {
  const coin = resolveCoin(query);
  if (!coin) {
    return { ok: false, error: `ارز «${String(query || '').trim()}» شناخته نشد؛ نماد (مثل BTC) یا نام فارسی (مثل بیت‌کوین) را بگو.`, source: 'CoinGecko' };
  }
  const d = Math.min(Math.max(Number(days) || 30, 1), 365);
  const cg = await fetchJson(`${CG_BASE}/coins/${encodeURIComponent(coin.id)}/market_chart?vs_currency=usd&days=${d}`, fetchImpl, opts.timeoutMs);
  if (cg.ok && cg.json && Array.isArray(cg.json.prices) && cg.json.prices.length >= 10) {
    const closes = cg.json.prices
      .filter((p) => Array.isArray(p) && Number.isFinite(Number(p[1])) && Number(p[1]) > 0)
      .map((p) => ({ t: Number(p[0]), price: Number(p[1]) }));
    if (closes.length >= 10) {
      return { ok: true, kind: 'crypto-history', symbol: coin.symbol, nameFa: coin.fa, days: d, points: closes.length, closes, source: 'CoinGecko', evidence: evidence('CoinGecko', `market_chart returned ${closes.length} closes for ${coin.id} over ${d}d — live fetch`), time: tehranNow(), date: tehranDate() };
    }
  }
  const triedCg = cg.status === 429 ? 'CoinGecko: محدودیت نرخ (HTTP 429)' : `CoinGecko: ${cg.status ? `HTTP ${cg.status}` : 'جواب نداد'}`;
  // Fallback: Kraken OHLC (public, no key; 1d candles, up to 720).
  if (coin.kraken) {
    const kr = await fetchJson(`${KRAKEN_BASE}/OHLC?pair=${coin.kraken}&interval=1440`, fetchImpl, opts.timeoutMs);
    const key = kr.ok && kr.json && kr.json.result && Object.keys(kr.json.result).find((k) => k !== 'last');
    const rows = key ? kr.json.result[key] : null;
    if (Array.isArray(rows) && rows.length >= 10) {
      const closes = rows
        .filter((r) => Array.isArray(r) && Number.isFinite(Number(r[4])) && Number(r[4]) > 0)
        .map((r) => ({ t: Number(r[0]) * 1000, price: Number(r[4]) }))
        .slice(-d);
      if (closes.length >= 10) {
        return { ok: true, kind: 'crypto-history', symbol: coin.symbol, nameFa: coin.fa, days: d, points: closes.length, closes, source: `Kraken (fallback؛ ${triedCg})`, evidence: evidence('Kraken', `OHLC returned ${closes.length} daily closes for ${coin.kraken} — live fetch`), time: tehranNow(), date: tehranDate() };
      }
    }
    return { ok: false, symbol: coin.symbol, nameFa: coin.fa, error: `تاریخچه‌ی قیمت «${coin.fa}» خوانده نشد (${triedCg}؛ Kraken: ${kr.status ? `HTTP ${kr.status}` : 'جواب نداد'}).`, source: 'CoinGecko + Kraken' };
  }
  return { ok: false, symbol: coin.symbol, nameFa: coin.fa, error: `تاریخچه‌ی قیمت «${coin.fa}» خوانده نشد (${triedCg}).`, source: 'CoinGecko' };
}

// ---------------------------------------------------------------------------
// Indicators — pure JS, no library. All take an array of closing
// prices (oldest first) and return numbers or null when there is not
// enough data. Verified locally against real BTC closes fetched
// 2026-12-01 (see test/v6.3-crypto.js).
// ---------------------------------------------------------------------------
function sma(values, period) {
  if (!Array.isArray(values) || values.length < period || period < 1) return null;
  const slice = values.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / period;
}

function ema(values, period) {
  if (!Array.isArray(values) || values.length < period || period < 1) return null;
  const k = 2 / (period + 1);
  let e = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) e = values[i] * k + e * (1 - k);
  return e;
}

function rsi(closes, period = 14) {
  if (!Array.isArray(closes) || closes.length < period + 1) return null;
  let gain = 0; let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gain += diff; else loss -= diff;
  }
  let avgGain = gain / period; let avgLoss = loss / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(diff, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-diff, 0)) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function macd(closes, fast = 12, slow = 26, signal = 9) {
  if (!Array.isArray(closes) || closes.length < slow + signal) return null;
  const fastE = ema(closes, fast); const slowE = ema(closes, slow);
  if (fastE === null || slowE === null) return null;
  // MACD line series: recompute EMA series to get the signal line.
  const kF = 2 / (fast + 1); const kS = 2 / (slow + 1);
  let eF = closes.slice(0, fast).reduce((a, b) => a + b, 0) / fast;
  let eS = closes.slice(0, slow).reduce((a, b) => a + b, 0) / slow;
  const line = [];
  for (let i = 0; i < closes.length; i++) {
    if (i >= fast) eF = closes[i] * kF + eF * (1 - kF);
    if (i >= slow) eS = closes[i] * kS + eS * (1 - kS);
    if (i >= slow - 1) line.push(eF - eS);
  }
  if (line.length < signal) return null;
  const signalLine = ema(line, signal);
  const macdLine = line[line.length - 1];
  if (signalLine === null) return null;
  return { macd: macdLine, signal: signalLine, histogram: macdLine - signalLine };
}

function analyzeCloses(closes) {
  const prices = closes.map((c) => c.price);
  const last = prices[prices.length - 1];
  const prev = prices[0];
  const changePct = prev > 0 ? ((last - prev) / prev) * 100 : null;
  const r = rsi(prices, 14);
  const m = macd(prices);
  const sma20 = sma(prices, 20); const sma50 = sma(prices, 50); const sma200 = sma(prices, 200);
  const rsiState = r === null ? null : (r >= 70 ? 'overbought' : r <= 30 ? 'oversold' : 'neutral');
  const trend = (sma50 !== null && sma200 !== null)
    ? (sma50 > sma200 ? 'uptrend' : 'downtrend')
    : (sma20 !== null ? (last > sma20 ? 'above-20d' : 'below-20d') : null);
  // Plain readings of the indicators — a description, never advice.
  const readings = [];
  if (rsiState === 'overbought') readings.push('RSI بالای ۷۰: اشباع خرید');
  else if (rsiState === 'oversold') readings.push('RSI زیر ۳۰: اشباع فروش');
  else if (r !== null) readings.push(`RSI خنثی (${+r.toFixed(2)})`);
  if (m) readings.push(m.histogram > 0 ? 'MACD مثبت (هیستوگرام بالای صفر)' : 'MACD منفی (هیستوگرام زیر صفر)');
  if (trend === 'uptrend') readings.push('میانگین ۵۰ روزه بالای ۲۰۰ روزه: روند صعودی');
  else if (trend === 'downtrend') readings.push('میانگین ۵۰ روزه زیر ۲۰۰ روزه: روند نزولی');
  else if (trend === 'above-20d') readings.push('قیمت بالای میانگین ۲۰ روزه');
  else if (trend === 'below-20d') readings.push('قیمت زیر میانگین ۲۰ روزه');
  return {
    last, changePct, points: prices.length,
    rsi: r === null ? null : +r.toFixed(2), rsiState,
    macd: m === null ? null : { macd: +m.macd.toFixed(2), signal: +m.signal.toFixed(2), histogram: +m.histogram.toFixed(2) },
    sma20: sma20 === null ? null : +sma20.toFixed(2),
    sma50: sma50 === null ? null : +sma50.toFixed(2),
    sma200: sma200 === null ? null : +sma200.toFixed(2),
    trend, readings,
  };
}

// Full analysis: fetch history, compute indicators, return a Persian
// summary built ONLY from the fetched numbers. `signal` is a plain
// reading of the indicators, labelled as such — never advice.
async function analyzeCrypto(query, days = 90, fetchImpl = fetch, opts = {}) {
  const hist = await getCryptoHistory(query, days, fetchImpl, opts);
  if (!hist.ok) return hist;
  const ind = analyzeCloses(hist.closes);
  return {
    ok: true, kind: 'crypto-analysis', symbol: hist.symbol, nameFa: hist.nameFa,
    days: hist.days, points: hist.points, source: hist.source,
    priceUsd: ind.last,
    changePct: ind.changePct === null ? null : +ind.changePct.toFixed(2),
    indicators: ind, readings: ind.readings,
    evidence: evidence(hist.source, `RSI/MACD/SMA computed from ${hist.points} closes actually fetched from ${hist.source} — no invented history`),
    note: 'این خواندن اندیکاتورهاست، نه پیشنهاد خرید/فروش.',
    time: tehranNow(), date: tehranDate(),
  };
}

// Chart PNG from ALREADY-FETCHED closes (never from invented data).
// cryptochart.py uses matplotlib, installed by the DOC-LIBS section.
function chartCrypto(closes, outFile, title) {
  return new Promise((resolve) => {
    if (!Array.isArray(closes) || closes.length < 2) {
      resolve({ ok: false, error: 'برای نمودار دست‌کم دو نقطه‌ی قیمت لازم است.' });
      return;
    }
    const dataFile = path.join(require('node:os').tmpdir(), `crypto-closes-${Date.now()}.json`);
    try { fs.writeFileSync(dataFile, JSON.stringify(closes)); } catch (err) {
      resolve({ ok: false, error: `نوشتن داده‌ی نمودار نشد: ${err.message}` });
      return;
    }
    const args = [CRYPTOCHART, dataFile, '--out', outFile];
    if (title) args.push('--title', String(title));
    execFile(PYTHON, args, { timeout: 120000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      try { fs.unlinkSync(dataFile); } catch { /* ignore */ }
      if (err && !stdout) {
        resolve({ ok: false, error: `نمودار ساخته نشد: ${(stderr || err.message).trim().slice(0, 300)}` });
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        if (parsed.ok && fs.existsSync(parsed.out)) {
          const size = fs.statSync(parsed.out).size;
          resolve({ ok: true, kind: 'crypto-chart', out: parsed.out, points: closes.length, size, evidence: evidence('cryptochart.py + matplotlib', `PNG drawn from ${closes.length} fetched closes; file verified on disk (${size} bytes)`) });
        } else {
          resolve({ ok: false, error: parsed.error || 'نمودار ساخته نشد.' });
        }
      } catch {
        resolve({ ok: false, error: `خروجی ابزار نمودار خوانا نبود: ${String(stdout).slice(0, 200)}` });
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Portfolio — local JSON only. Amounts come from the user; prices come
// from the live chain only. A holding that cannot be priced is
// reported with its error and left OUT of the total.
// ---------------------------------------------------------------------------
function loadPortfolio(file = PORTFOLIO_FILE) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    const holdings = Array.isArray(parsed.holdings) ? parsed.holdings : [];
    return { ok: true, holdings: holdings.filter((h) => h && h.symbol && Number.isFinite(Number(h.amount))) };
  } catch (err) {
    if (err.code === 'ENOENT') return { ok: true, holdings: [] };
    return { ok: false, error: `فایل سبد خوانده نشد: ${err.message}` };
  }
}

function savePortfolio(holdings, file = PORTFOLIO_FILE) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ updatedAt: new Date().toISOString(), holdings }, null, 2));
    return { ok: true, file, count: holdings.length };
  } catch (err) {
    return { ok: false, error: `ذخیره‌ی سبد نشد: ${err.message}` };
  }
}

function addHolding(symbol, amount, file = PORTFOLIO_FILE) {
  const coin = resolveCoin(symbol);
  if (!coin) return { ok: false, error: `ارز «${symbol}» شناخته نشد.` };
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, error: 'مقدار باید عدد مثبت باشد.' };
  const loaded = loadPortfolio(file);
  if (!loaded.ok) return loaded;
  const holdings = loaded.holdings.filter((h) => h.symbol !== coin.symbol);
  holdings.push({ symbol: coin.symbol, amount: amt, addedAt: new Date().toISOString() });
  const saved = savePortfolio(holdings, file);
  if (!saved.ok) return saved;
  return { ok: true, kind: 'portfolio-add', symbol: coin.symbol, nameFa: coin.fa, amount: amt, count: holdings.length };
}

function removeHolding(symbol, file = PORTFOLIO_FILE) {
  const coin = resolveCoin(symbol);
  if (!coin) return { ok: false, error: `ارز «${symbol}» شناخته نشد.` };
  const loaded = loadPortfolio(file);
  if (!loaded.ok) return loaded;
  const holdings = loaded.holdings.filter((h) => h.symbol !== coin.symbol);
  if (holdings.length === loaded.holdings.length) return { ok: false, error: `«${coin.fa}» در سبد نیست.` };
  const saved = savePortfolio(holdings, file);
  if (!saved.ok) return saved;
  return { ok: true, kind: 'portfolio-remove', symbol: coin.symbol, count: holdings.length };
}

async function portfolioValue(fetchImpl = fetch, opts = {}, file = PORTFOLIO_FILE) {
  const loaded = loadPortfolio(file);
  if (!loaded.ok) return loaded;
  if (!loaded.holdings.length) {
    return { ok: true, kind: 'portfolio', holdings: [], totalUsd: 0, priced: 0, unpriced: [], note: 'سبد خالی است؛ با addHolding ارز اضافه کن.' };
  }
  const rows = [];
  const unpriced = [];
  let total = 0;
  for (const h of loaded.holdings) {
    const p = await getCryptoPrice(h.symbol, fetchImpl, opts);
    if (!p.ok) { unpriced.push({ symbol: h.symbol, amount: h.amount, error: p.error }); continue; }
    const value = p.priceUsd * Number(h.amount);
    total += value;
    rows.push({ symbol: h.symbol, nameFa: p.nameFa, amount: Number(h.amount), priceUsd: p.priceUsd, valueUsd: +value.toFixed(2), change24hPct: p.change24hPct, source: p.source });
  }
  return {
    ok: true, kind: 'portfolio', holdings: rows, totalUsd: +total.toFixed(2),
    priced: rows.length, unpriced,
    evidence: evidence('CoinGecko + CoinPaprika + Kraken', `${rows.length}/${loaded.holdings.length} holdings priced from live fetches; total covers priced holdings only — unpriced ones were never guessed into it`),
    note: unpriced.length ? 'جمع فقط روی ارزهایی حساب شده که قیمت زنده‌شان خوانده شد؛ بقیه حدس زده نشدند.' : 'همه‌ی ارزها با قیمت زنده حساب شدند.',
    time: tehranNow(), date: tehranDate(),
  };
}

// ---------------------------------------------------------------------------
// Exchange market data via ccxt (public endpoints only, NO keys).
// crypto-ccxt.py takes no key arguments — by construction it cannot
// authenticate, so it can never place an order or touch an account.
// ---------------------------------------------------------------------------
function ccxtMarket(exchange, op, symbol) {
  return new Promise((resolve) => {
    const ex = String(exchange || 'kraken').toLowerCase().replace(/[^a-z0-9]/g, '');
    const validOp = ['ticker', 'orderbook', 'exchanges'].includes(String(op)) ? String(op) : 'ticker';
    const args = [CCXT_TOOL, validOp, '--exchange', ex];
    if (symbol) args.push('--symbol', String(symbol));
    execFile(PYTHON, args, { timeout: 60000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && !stdout) {
        const msg = String(stderr || err.message || '');
        if (/No module named 'ccxt'|No module named ccxt/.test(msg)) {
          resolve({ ok: false, error: 'ابزار ccxt نصب نیست؛ در کداسپیس اجراش کن: bash .devcontainer/setup-media-tools.sh — یا pip install ccxt.' });
          return;
        }
        resolve({ ok: false, error: `داده‌ی صرافی خوانده نشد: ${msg.trim().slice(0, 300)}` });
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        if (parsed.ok) parsed.evidence = evidence(`ccxt/${ex}`, `public ${validOp} fetched from ${ex} via ccxt — no key used, no account touched`);
        resolve(parsed);
      } catch {
        resolve({ ok: false, error: `خروجی ccxt خوانا نبود: ${String(stdout).slice(0, 200)}` });
      }
    });
  });
}

// Trading execution — REFUSED BY DESIGN. Placing an order needs an
// exchange API key; no key is wired here and this function never
// pretends a trade happened. It names exactly what is missing so the
// bot can ask the user for it through the credential flow.
function trade() {
  return {
    ok: false, needsKey: true, kind: 'trade-refused',
    error: 'معامله بدون کلید API صرافی ممکن نیست — هیچ کلید صرافی‌ای وصل نشده است. اگر می‌خواهی معامله کنم، کلید API صرافی‌ات را از مسیر امن ربات بده (فقط با دسترسی معامله، بدون برداشت)؛ تا آن موقع فقط قیمت، تحلیل و سبد را با داده‌ی زنده می‌دهم، نه معامله.',
  };
}

module.exports = {
  COINS, resolveCoin, getCryptoPrice, getCryptoHistory,
  sma, ema, rsi, macd, analyzeCloses, analyzeCrypto, chartCrypto,
  loadPortfolio, savePortfolio, addHolding, removeHolding, portfolioValue,
  ccxtMarket, trade, PORTFOLIO_FILE,
};
