// Live currency rates — Mini-Hermes v4. Zero-dep, stdlib fetch only,
// no keys anywhere.
//
// Sources (all keyless):
// - FX for 160+ currencies: https://open.er-api.com/v6/latest/USD
//   (ExchangeRate-API free endpoint; 1 USD = X units of each currency).
// - IRR market price: TGJU via live.getDollarPrice — the Tehran free
//   market dollar CLOSE, the same number the /dollar command reports.
//
// HONESTY RULES (user 2026-12-01: never present a computed rate as a
// directly fetched market price):
// - USD vs IRR is a DIRECT market price from TGJU (computed: false).
// - IRR itself is 1 by definition; its USD rate is the TGJU market
//   close — NOT er-api's IRR rate, which is the official rate and
//   says nothing about the Tehran market.
// - Every other currency's IRR price is a CROSS-RATE: (TGJU dollar
//   close) / (er-api units-per-USD). It is labelled computed: true
//   and the source string says «محاسبه‌شده» — it is not a market
//   quote for that currency in Tehran.
// - If TGJU fails, the whole call fails with a specific error naming
//   TGJU: an IRR price without the market dollar rate would be a
//   guess, and a guess is worse than saying so.
// - «تومان» resolves to IRR with unit TOMAN: 1 تومان = 10 ریال.
// - A place no geocoder knows is not this module's problem; a
//   currency er-api does not list returns a specific error naming it.
//
// Return: { ok:true, code, nameFa, unit, rateVsUSD, rateVsIRR,
//   computed, source, time, dateJalali, usdToIrr } or
//   { ok:false, error, source } with a specific Persian reason.
// rateVsUSD = units of this currency per 1 USD (er-api convention;
//   1 for USD). rateVsIRR = rials per 1 unit of this currency.
'use strict';

const { getDollarPrice, fetchJson, normalizeFaName } = require('./live');

const ER_API_BASE = process.env.LIVE_ERAPI_BASE || 'https://open.er-api.com/v6/latest/USD';

// ISO code -> Persian + English names. The map is the resolver's
// vocabulary: code, English name and Persian name all resolve.
const CURRENCY_NAMES = {
  USD: { fa: 'دلار آمریکا', en: 'US Dollar' },
  EUR: { fa: 'یورو', en: 'Euro' },
  GBP: { fa: 'پوند انگلیس', en: 'British Pound' },
  AED: { fa: 'درهم امارات', en: 'UAE Dirham' },
  TRY: { fa: 'لیر ترکیه', en: 'Turkish Lira' },
  CNY: { fa: 'یوان چین', en: 'Chinese Yuan' },
  JPY: { fa: 'ین ژاپن', en: 'Japanese Yen' },
  CHF: { fa: 'فرانک سوئیس', en: 'Swiss Franc' },
  RUB: { fa: 'روبل روسیه', en: 'Russian Ruble' },
  CAD: { fa: 'دلار کانادا', en: 'Canadian Dollar' },
  AUD: { fa: 'دلار استرالیا', en: 'Australian Dollar' },
  NZD: { fa: 'دلار نیوزیلند', en: 'New Zealand Dollar' },
  SGD: { fa: 'دلار سنگاپور', en: 'Singapore Dollar' },
  HKD: { fa: 'دلار هنگ‌کنگ', en: 'Hong Kong Dollar' },
  INR: { fa: 'روپیه هند', en: 'Indian Rupee' },
  PKR: { fa: 'روپیه پاکستان', en: 'Pakistani Rupee' },
  KRW: { fa: 'وون کره', en: 'South Korean Won' },
  SAR: { fa: 'ریال عربستان', en: 'Saudi Riyal' },
  QAR: { fa: 'ریال قطر', en: 'Qatari Riyal' },
  KWD: { fa: 'دینار کویت', en: 'Kuwaiti Dinar' },
  IQD: { fa: 'دینار عراق', en: 'Iraqi Dinar' },
  BHD: { fa: 'دینار بحرین', en: 'Bahraini Dinar' },
  OMR: { fa: 'ریال عمان', en: 'Omani Rial' },
  JOD: { fa: 'دینار اردن', en: 'Jordanian Dinar' },
  AFN: { fa: 'افغانی', en: 'Afghan Afghani' },
  AZN: { fa: 'منات آذربایجان', en: 'Azerbaijani Manat' },
  AMD: { fa: 'درام ارمنستان', en: 'Armenian Dram' },
  GEL: { fa: 'لاری گرجستان', en: 'Georgian Lari' },
  THB: { fa: 'بات تایلند', en: 'Thai Baht' },
  MYR: { fa: 'رینگیت مالزی', en: 'Malaysian Ringgit' },
  SEK: { fa: 'کرون سوئد', en: 'Swedish Krona' },
  NOK: { fa: 'کرون نروژ', en: 'Norwegian Krone' },
  DKK: { fa: 'کرون دانمارک', en: 'Danish Krone' },
  PLN: { fa: 'زلوتی لهستان', en: 'Polish Zloty' },
  CZK: { fa: 'کرون چک', en: 'Czech Koruna' },
  HUF: { fa: 'فورینت مجارستان', en: 'Hungarian Forint' },
  BRL: { fa: 'رئال برزیل', en: 'Brazilian Real' },
  MXN: { fa: 'پزوی مکزیک', en: 'Mexican Peso' },
  ZAR: { fa: 'رند آفریقای جنوبی', en: 'South African Rand' },
  ILS: { fa: 'شکل اسرائیل', en: 'Israeli Shekel' },
  EGP: { fa: 'پوند مصر', en: 'Egyptian Pound' },
  LBP: { fa: 'لیره لبنان', en: 'Lebanese Pound' },
  SYP: { fa: 'لیره سوریه', en: 'Syrian Pound' },
  IRR: { fa: 'ریال ایران', en: 'Iranian Rial' },
};

// Short / ambiguous Persian names. Bare «دینار» is the Iraqi dinar
// (the one that matters in this market); «پوند» is sterling, «لیر»
// is the Turkish lira. Longer forms below disambiguate.
const FA_NAME_ALIASES = {
  'دلار': 'USD', 'دلارامریکا': 'USD',
  'یورو': 'EUR', 'پوند': 'GBP', 'پوندانگلیس': 'GBP',
  'درهم': 'AED', 'درهمامارات': 'AED',
  'لیر': 'TRY', 'لیرترکیه': 'TRY', 'لیره': 'TRY',
  'دینار': 'IQD', 'دینارعراق': 'IQD', 'دینارکویت': 'KWD',
  'دیناربحرین': 'BHD', 'دیناراردن': 'JOD',
  'ریال': 'IRR', 'ریالایران': 'IRR', 'تومان': 'IRR',
  'فرانک': 'CHF', 'فرانکسوئیس': 'CHF',
  'ین': 'JPY', 'ینژاپن': 'JPY', 'یوان': 'CNY', 'یوانچین': 'CNY',
  'روبل': 'RUB', 'روبلروسیه': 'RUB',
  'ریالعربستان': 'SAR', 'ریالقطر': 'QAR', 'ریالعمان': 'OMR',
  'افغانی': 'AFN', 'روپیه': 'INR', 'روپیههند': 'INR', 'روپیهپاکستان': 'PKR',
  'وون': 'KRW', 'وونکره': 'KRW', 'منات': 'AZN',
  'درام': 'AMD', 'لاری': 'GEL', 'بات': 'THB', 'رینگیت': 'MYR',
  'کرونسوئد': 'SEK', 'کروننروژ': 'NOK', 'کروندانمارک': 'DKK',
  'زلوتی': 'PLN', 'کرونچک': 'CZK', 'فورینت': 'HUF',
  'رئال': 'BRL', 'پزو': 'MXN', 'رند': 'ZAR', 'شکل': 'ILS',
  'پوندمصر': 'EGP', 'لیرهلبنان': 'LBP', 'لیرهسوریه': 'SYP',
  'دلارکانادا': 'CAD', 'دلاراسترالیا': 'AUD', 'دلارنیوزیلند': 'NZD',
  'دلارسنگاپور': 'SGD', 'دلارهنگکنگ': 'HKD',
};

// Short English names, DERIVED from CURRENCY_NAMES so the vocabulary
// stays in one place: the last word of each English name
// ("US Dollar" -> "dollar", "Turkish Lira" -> "lira", "Saudi Riyal"
// -> "riyal"). First claim wins in table order, so "dollar" is USD,
// "pound" is GBP and "riyal" is SAR — the same precedence the Persian
// aliases use. Plurals ("dollars", "euros") resolve too.
// "dinar" is excluded from the derivation on purpose: bare «دینار»
// is the Iraqi dinar (FA_NAME_ALIASES), while table order would claim
// it for Kuwait first. It is set explicitly below.
const EN_NAME_ALIASES = {};
for (const [code, names] of Object.entries(CURRENCY_NAMES)) {
  const last = names.en.toLowerCase().split(/\s+/).pop();
  if (last === 'dinar') continue;
  if (!EN_NAME_ALIASES[last]) EN_NAME_ALIASES[last] = code;
  if (!EN_NAME_ALIASES[last + 's']) EN_NAME_ALIASES[last + 's'] = code;
}
EN_NAME_ALIASES.dinar = 'IQD';
EN_NAME_ALIASES.dinars = 'IQD';
// Same rule for "rial": table order would claim it for Oman, but bare
// «ریال» is the Iranian rial (FA_NAME_ALIASES).
EN_NAME_ALIASES.rial = 'IRR';
EN_NAME_ALIASES.rials = 'IRR';
// Spellings the table does not contain.
EN_NAME_ALIASES.sterling = 'GBP';
EN_NAME_ALIASES.rouble = 'RUB';
EN_NAME_ALIASES.roubles = 'RUB';

// Currency symbols. ¥ is shared by JPY and CNY — it resolves to JPY
// (the common association); یوان/ین or the code disambiguate.
const SYMBOL_ALIASES = {
  '$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY',
  '₹': 'INR', '₽': 'RUB', '₺': 'TRY',
};

// Normalize a raw user reply BEFORE lookup: trim, lowercase Latin
// letters (Persian is unaffected), strip trailing ؟?.,! (the bot's
// «کدوم ارز؟» prompt invites a trailing ؟), collapse internal
// whitespace. The raw string is never looked up.
function normalizeCurrencyQuery(q) {
  return String(q || '')
    .trim()
    .toLowerCase()
    .replace(/[؟?.,!]+$/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveCurrency(query) {
  const nq = normalizeCurrencyQuery(query);
  if (!nq) return null;
  if (SYMBOL_ALIASES[nq]) {
    return { code: SYMBOL_ALIASES[nq], unit: 'CODE' };
  }
  const norm = normalizeFaName(nq);
  if (FA_NAME_ALIASES[norm]) {
    return { code: FA_NAME_ALIASES[norm], unit: norm === 'تومان' ? 'TOMAN' : 'CODE' };
  }
  if (EN_NAME_ALIASES[nq]) {
    return { code: EN_NAME_ALIASES[nq], unit: 'CODE' };
  }
  for (const [code, names] of Object.entries(CURRENCY_NAMES)) {
    if (normalizeFaName(names.fa) === norm
      || names.en.toLowerCase() === nq) {
      return { code, unit: 'CODE' };
    }
  }
  const upper = nq.toUpperCase().replace(/[^A-Z]/g, '');
  if (/^[A-Z]{3}$/.test(upper)) {
    // A bare ISO code resolves even if it is not in CURRENCY_NAMES:
    // er-api lists 160+ currencies and the live check decides.
    return { code: upper, unit: 'CODE' };
  }
  return null;
}

async function getCurrencyRate(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) {
    return { ok: false, error: 'نام یا کد ارز را بگو؛ مثلاً «یورو» یا «EUR».', source: 'er-api.org' };
  }
  const resolved = resolveCurrency(q);
  if (!resolved) {
    return {
      ok: false,
      error: `«${q}» ارز شناخته‌شده‌ای نیست؛ کد سه‌حرفی ارز (مثل EUR) یا نام فارسی آن (مثل یورو) را بگو.`,
      source: 'er-api.org',
    };
  }
  const { code } = resolved;
  const nameFa = code === 'IRR' && resolved.unit === 'TOMAN'
    ? 'تومان (ریال ایران)'
    : (CURRENCY_NAMES[code] ? CURRENCY_NAMES[code].fa : code);

  const fx = await fetchJson(ER_API_BASE, fetchImpl, opts.timeoutMs);
  if (!fx.ok || !fx.json || !fx.json.rates
    || (fx.json.result && fx.json.result !== 'success')) {
    return {
      ok: false,
      error: `نرخ زنده ارز از er-api.org خوانده نشد${fx.status ? ` (HTTP ${fx.status})` : ' (ارتباط برقرار نشد)'}؛ قیمت «${nameFa}» در دسترس نیست.`,
      source: 'er-api.org',
    };
  }
  const rates = fx.json.rates;

  // The IRR leg always needs the Tehran market dollar close.
  const tgju = await getDollarPrice(fetchImpl, opts);
  if (!tgju.ok) {
    return {
      ok: false,
      error: `قیمت دلار بازار تهران از TGJU خوانده نشد (${tgju.error || 'منبع جواب نداد'})؛ بدون قیمت دلار، نرخ ریالی «${nameFa}» قابل محاسبه نیست.`,
      source: 'TGJU',
    };
  }
  const usdToIrr = tgju.priceRial;
  const time = fx.json.time_last_update_utc || null;

  if (code === 'USD') {
    // Direct market price, not computed.
    return {
      ok: true, code, nameFa, unit: 'USD',
      rateVsUSD: 1, rateVsIRR: usdToIrr,
      computed: false, source: 'TGJU (بازار آزاد تهران)',
      time, dateJalali: tgju.dateJalali, usdToIrr,
    };
  }
  if (code === 'IRR') {
    // 1 تومان = 10 ریال؛ the market USD rate is the TGJU close.
    const perUnitIrr = resolved.unit === 'TOMAN' ? 0.1 : 1;
    return {
      ok: true, code, nameFa, unit: resolved.unit === 'TOMAN' ? 'TOMAN' : 'IRR',
      rateVsUSD: usdToIrr * perUnitIrr, rateVsIRR: perUnitIrr,
      computed: false, source: 'TGJU (بازار آزاد تهران)',
      time, dateJalali: tgju.dateJalali, usdToIrr,
    };
  }
  const perUsd = Number(rates[code]);
  if (!Number.isFinite(perUsd) || perUsd <= 0) {
    return {
      ok: false,
      error: `ارز «${code}» (${nameFa}) در نرخ‌های زنده er-api.org نیست؛ یا کد را اشتباه گفته‌ای یا این ارز در فهرست ۱۶۰+ ارز زنده نیست.`,
      source: 'er-api.org',
    };
  }
  return {
    ok: true, code, nameFa, unit: code,
    rateVsUSD: perUsd,
    // Cross-rate, honestly labelled: TGJU dollar close / er-api rate.
    rateVsIRR: usdToIrr / perUsd,
    computed: true,
    source: 'er-api.org + TGJU (محاسبه‌شده از قیمت دلار)',
    time, dateJalali: tgju.dateJalali, usdToIrr,
  };
}

module.exports = { getCurrencyRate, resolveCurrency, CURRENCY_NAMES, EN_NAME_ALIASES, SYMBOL_ALIASES };
