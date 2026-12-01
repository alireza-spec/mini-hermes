// shopping.js — Mini-Hermes v6.3 SILCO-PARITY port, SHOPPING section
// (2026-12-01, code only). Shopping sites: live price search +
// comparison, product info + reviews, order/reservation drafts.
// No new dependencies, no installs (0 MB): node built-ins + the
// repo's own live.js (searchWeb) and browse.js (openPage).
//
// HONESTY RULE (user order 2026-12-01 00:08 — cross-cutting): a price
// is only ever quoted LIVE, with its source and check time — never
// from memory, never stale, never invented. A "done" claim needs a
// real execution AND verification first; the evidence (what ran, what
// was checked) is part of the reply.
//
// Live lanes (verified from this VM 2026-12-01):
//   - Torob public search API (api.torob.com, no key): HTTP 200,
//     real `price` (rial) per product — the primary price lane.
//     UPDATE 2026-12-01 ~20:45 UTC: Torob now answers this VM with
//     HTTP 490 + an arCaptcha "آیا شما یک ربات هستید؟" page (274 KB,
//     browser UA sent — the gate is IP-based, not UA-based), so the
//     lane returns ok:false with the HTTP status named and NEVER an
//     invented price. Re-check from the codespace at deploy time —
//     different egress may pass. Digikala HTML returns 200 but only
//     a ~15 KB shell (bot-guard), so Digikala prices come via search
//     snippets, never scraped. VM egress was slow this run too
//     (example.com 19.7s, DDG 202 in 15.8s).
//   - DuckDuckGo/Bing search (live.searchWeb) as the second lane.
//   - Product pages via browse.openPage (Playwright) when a browser
//     is available; honest refusal without one.
//
// Orders / reservations: ONLY as a draft, ONLY with his explicit
// approval (confirmed), and ONLY when the account + payment route are
// named. No purchase or booking is EVER executed by this module —
// there is no logged-in shop session and no wallet here. A confirmed
// draft says exactly what step is still his (open the shop checkout
// and pay). An unconfirmed or account-less request is refused with
// the exact missing piece named.
'use strict';

const live = require('./live');
const browse = require('./browse');
const approval = require('./approval');

// Live-status producer contract (umbrella bar 2026-12-01 00:12): see
// research.js — phases via opts.onProgress, cooperative stop via
// opts.shouldStop(). The pill + Stop button are the presentation
// layer's job; this module only emits phases.
function emit(opts, phase, label) {
  if (opts && typeof opts.onProgress === 'function') {
    try { opts.onProgress({ phase, label: label || phase }); } catch { /* progress must never break the task */ }
  }
}
function stopped(opts) {
  return !!(opts && typeof opts.shouldStop === 'function' && opts.shouldStop());
}

const TOROB_BASE = 'https://api.torob.com/v4/base-product/search/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function nowIso() { return new Date().toISOString(); }

async function fetchJson(url, fetchImpl, timeoutMs) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 20000);
  try {
    const res = await run(url, { headers: { 'user-agent': UA, accept: 'application/json,*/*' }, signal: ctrl.signal });
    if (!res.ok) return { ok: false, status: res.status };
    const text = await res.text();
    try { return { ok: true, json: JSON.parse(text) }; }
    catch { return { ok: false, error: 'پاسخ خوانا نبود.' }; }
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'timeout' : String(err.message || err).slice(0, 120) };
  } finally { clearTimeout(timer); }
}

// Torob public search: real live prices (rial), no key.
async function torobSearch(query, fetchImpl, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام کالا را بگو.', source: 'Torob API' };
  const url = `${TOROB_BASE}?q=${encodeURIComponent(q)}&page=${Number(opts.page) || 0}`;
  const r = await fetchJson(url, fetchImpl);
  if (!r.ok) {
    return { ok: false, error: r.error || `Torob جواب نداد (HTTP ${r.status}).`, source: 'Torob API' };
  }
  const results = (r.json.results || []).slice(0, Number(opts.limit) || 8).map((it) => ({
    name: [it.name1, it.name2].filter(Boolean).join(' ').slice(0, 200),
    priceRial: typeof it.price === 'number' ? it.price : null,
    priceText: it.price_text || null,
    shopText: it.shop_text || null,
    stockStatus: it.stock_status || null,
    url: it.web_client_absolute_url || null,
    image: it.image_url || null,
  }));
  return { ok: true, source: 'Torob API', query: q, checkedAt: nowIso(), count: r.json.count || results.length, results };
}

async function comparePrices(product, opts = {}) {
  const q = String(product || '').trim();
  if (!q) return { ok: false, error: 'نام کالا را بگو.' };
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const checkedAt = nowIso();
  emit(opts, 'searching', 'جست‌وجوی زنده‌ی قیمت');
  if (stopped(opts)) return { ok: false, stopped: true, error: 'مقایسه‌ی قیمت متوقف شد.' };
  const [torob, priceWeb, buyWeb] = await Promise.all([
    torobSearch(q, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e), source: 'Torob API' })),
    live.searchWeb(`قیمت ${q}`, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
    live.searchWeb(`${q} خرید`, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
  ]);
  const torobItems = torob.ok ? torob.results : [];
  const priced = torobItems.filter((i) => typeof i.priceRial === 'number');
  const cheapest = priced.length
    ? priced.reduce((a, b) => (a.priceRial <= b.priceRial ? a : b))
    : null;
  const webResults = [
    ...((priceWeb.ok && priceWeb.results) || []),
    ...((buyWeb.ok && buyWeb.results) || []),
  ];
  const seen = new Set();
  const web = webResults.filter((r) => {
    if (!r.url || seen.has(r.url)) return false;
    seen.add(r.url);
    return true;
  }).slice(0, 8);
  const ok = torob.ok || priceWeb.ok || buyWeb.ok;
  emit(opts, ok ? 'done' : 'error', ok ? 'قیمت‌ها خوانده شد' : 'هیچ منبعی قیمت نداد');
  return {
    ok,
    kind: 'price-compare',
    product: q,
    checkedAt,
    torob: torobItems,
    cheapest,
    web,
    lanes: {
      torob: torob.ok ? { found: torobItems.length } : { error: torob.error },
      priceSearch: priceWeb.ok ? { found: (priceWeb.results || []).length, source: priceWeb.source } : { error: priceWeb.error },
      buySearch: buyWeb.ok ? { found: (buyWeb.results || []).length, source: buyWeb.source } : { error: buyWeb.error },
    },
    note: 'قیمت‌ها زنده‌اند و در همین لحظه خوانده شده‌اند (checkedAt) — قیمت دیروز یا قیمت حدسی نیست. اگر یک لاین جواب نداد، همان‌جا گفته شده.',
    error: ok ? undefined : 'هیچ منبعی قیمت نداد.',
  };
}

// Reviews: search angles for user opinions, plus the product page
// itself when a URL is given (browser leg). Summary is AI when the
// brain is there, else extractive top snippets — both cite sources.
async function productReviews(input, opts = {}) {
  const url = String((input && input.url) || '').trim();
  const query = String((input && (input.product || input.query || input.text)) || '').trim();
  if (!url && !query) return { ok: false, error: 'نام کالا یا آدرس صفحه‌اش را بده.' };
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const sources = [];
  emit(opts, 'searching', 'خواندن نقد و نظر خریداران');
  if (stopped(opts)) return { ok: false, stopped: true, error: 'خواندن نقدها متوقف شد.' };
  if (url) {
    const page = await browse.openPage(url, { screenshot: false });
    if (page.ok) {
      sources.push({ title: 'صفحه‌ی کالا', url, snippet: String(page.text || '').slice(0, 1500), source: 'product-page' });
    } else {
      sources.push({ title: 'صفحه‌ی کالا', url, snippet: '', source: 'product-page', error: page.error });
    }
  }
  const q = query || url;
  const [revWeb, opinionWeb] = await Promise.all([
    live.searchWeb(`${q} review بررسی`, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
    live.searchWeb(`${q} نظرات کاربران`, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
  ]);
  for (const run of [revWeb, opinionWeb]) {
    if (run && run.ok) {
      for (const r of (run.results || []).slice(0, 5)) {
        sources.push({ title: r.title, url: r.url, snippet: r.snippet || '', source: run.source });
      }
    }
  }
  const usable = sources.filter((s) => s.snippet);
  if (!usable.length) {
    return { ok: false, error: 'نقد یا نظری برای این کالا پیدا نشد.', sources };
  }
  const numbered = usable.slice(0, 8).map((s, i) => `[${i + 1}] ${s.title} (${s.url || s.source}) — ${s.snippet.slice(0, 300)}`).join('\n');
  if (opts.ai) {
    emit(opts, 'thinking', 'خلاصه‌ی نقدها با هوش مصنوعی');
    if (stopped(opts)) return { ok: false, stopped: true, error: 'خلاصه‌ی نقدها متوقف شد.' };
    const r = await opts.ai([{
      role: 'user',
      content: `این‌ها نقد و نظر خریداران درباره‌ی «${q}» است. صادقانه خلاصه کن: خریداران واقعاً چه گفتند (خوب و بد)، با ذکر شماره‌ی منبع [n] بعد از هر نکته. چیزی اضافه نکن؛ اگر نظری ضد و نقیض است هر دو را بنویس.\n\n${numbered}`,
    }], { maxTokens: 2000 });
    if (r.ok) return { ok: true, kind: 'product-reviews', method: 'ai', query: q, summary: r.text, model: r.model, sources: usable.slice(0, 8) };
    return { ok: true, kind: 'product-reviews', method: 'extractive-ai-failed', query: q, summary: numbered, aiError: r.error, sources: usable.slice(0, 8) };
  }
  emit(opts, 'done', 'نقدها خوانده شد');
  return { ok: true, kind: 'product-reviews', method: 'extractive', query: q, summary: numbered, sources: usable.slice(0, 8) };
}

// Order / reservation: DRAFT ONLY. Nothing is ever executed here.
function prepareOrder(input) {
  const item = String((input && (input.item || input.product)) || '').trim();
  if (!item) return { ok: false, error: 'چه چیزی سفارش داده شود؟ (نام کالا/خدمت را بگو).' };
  const shop = String((input && (input.shop || input.site)) || '').trim();
  if (!shop) return { ok: false, error: 'از کدام سایت/فروشگاه؟ (نام فروشگاه را بگو).' };
  const price = input && input.price !== undefined && input.price !== null && input.price !== '' ? Number(input.price) : null;
  if (price !== null && (!Number.isFinite(price) || price <= 0)) return { ok: false, error: 'قیمت باید عدد مثبت باشد.' };
  const account = String((input && input.account) || '').trim();
  const payment = String((input && input.payment) || '').trim();
  const draft = {
    item, shop,
    priceRial: price,
    quantity: Number((input && input.quantity) || 1),
    account: account || null,
    payment: payment || null,
    note: String((input && input.note) || '').slice(0, 300),
    preparedAt: nowIso(),
  };
  // APPROVAL GATE (user 2026-12-02 00:20): an order/reservation is
  // consequential — propose first (تایید/لغو card, 5-min expiry,
  // single use). The server 'skill-confirm' executor re-runs with
  // confirmed:true on تایید, carrying confirmArgs so the order
  // survives the re-run. confirmed:true ONLY ever arrives from that
  // executor — never from plain chat text.
  if (!input.confirmed) {
    return {
      ...approval.propose('order',
        `سفارش «${item}» از ${shop}${price !== null ? ` — ${price.toLocaleString('en-US')} تومان` : ''} ثبت شود؟ بدون تایید تو هیچ سفارشی ثبت نمی‌شود.`,
        { action: 'order', item, shop, price, quantity: draft.quantity, account: account || undefined, payment: payment || undefined, note: draft.note || undefined }),
      draft,
    };
  }
  if (!account || !payment) {
    const missing = [!account ? 'حساب فروشگاه (کدام حساب؟)' : null, !payment ? 'روش پرداخت (کدام کارت/حساب؟)' : null].filter(Boolean).join(' و ');
    return { ok: false, error: `سفارش تایید شد ولی ثبت نمی‌شود — این‌ها معلوم نیست: ${missing}. اول بگو با کدام حساب و چطور پرداخت می‌کنی.`, draft, needsAccount: true };
  }
  return {
    ok: true,
    kind: 'order-draft',
    draft,
    note: 'پیش‌نویس تایید شد — ولی این سفارش نیست: ربات نه حساب واردشده‌ی فروشگاه دارد و نه پرداخت انجام می‌دهد. برای ثبت نهایی، صفحه‌ی تسویه‌ی فروشگاه را خودت باز کن و با همین حساب/پرداخت کاملش کن.',
  };
}

module.exports = { torobSearch, comparePrices, productReviews, prepareOrder, TOROB_BASE };
