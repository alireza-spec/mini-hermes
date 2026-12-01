// travel.js — Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01, code only).
//
// Travel search + comparison (deepens the thin 'travel' skill, which
// was only searchWeb+getWeather). Flights, hotels, restaurants and
// events are each searched live as their own angle, the destination
// weather comes with the 7-day forecast (live.getWeatherForecast),
// the date is shown in Jalali (dates.formatJalali), and the trip
// cost is added up from the user's own numbers (finance.tripCost).
// No new dependencies, no installs (0 MB): node built-ins + the
// repo's own live.js / dates.js / finance.js.
//
// Honest limit, stated in every result: this is SEARCH and
// comparison only. A live booking (flight/hotel/ticket purchase)
// needs the booking site's account + a live checkout step the bot
// cannot complete from the codespace — the result says exactly
// which step is missing instead of pretending a booking happened.
// Prices are quoted from the search results with their source, never
// from memory.
'use strict';

const live = require('./live');
const dates = require('./dates');
const finance = require('./finance');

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

async function planTrip(input, opts = {}) {
  const dest = String((input && (input.destination || input.query || input.text)) || '').trim();
  if (!dest) return { ok: false, error: 'مقصد سفر را بگو.' };
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const dateStr = input.date ? String(input.date) : null;
  let jalali = null;
  if (dateStr) {
    const d = new Date(dateStr);
    if (!Number.isNaN(d.getTime())) jalali = dates.formatJalali(d);
  }
  const angles = {
    flights: `پرواز ${dest}`,
    hotels: `هتل ${dest}`,
    restaurants: `رستوران ${dest}`,
    events: `رویداد ${dest}`,
  };
  emit(opts, 'searching', 'جست‌وجوی سفر');
  if (stopped(opts)) return { ok: false, stopped: true, error: 'برنامه‌ی سفر متوقف شد.' };
  const [flights, hotels, restaurants, events, weather, forecast] = await Promise.all([
    live.searchWeb(angles.flights, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
    live.searchWeb(angles.hotels, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
    live.searchWeb(angles.restaurants, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
    live.searchWeb(angles.events, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
    live.getWeather(dest, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
    live.getWeatherForecast(dest, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
  ]);
  let cost = null;
  if (input.costLines) {
    const c = finance.tripCost({ lines: input.costLines, people: input.people });
    if (c.ok) cost = c;
  }
  const found = [flights, hotels, restaurants, events, weather].some((r) => r && r.ok);
  emit(opts, found ? 'done' : 'error', found ? 'برنامه‌ی سفر آماده شد' : 'نتیجه‌ای پیدا نشد');
  return {
    ok: found,
    kind: 'trip-plan',
    destination: dest,
    date: dateStr,
    dateJalali: jalali,
    flights: flights.ok ? (flights.results || []) : [],
    hotels: hotels.ok ? (hotels.results || []) : [],
    restaurants: restaurants.ok ? (restaurants.results || []) : [],
    events: events.ok ? (events.results || []) : [],
    weather: weather.ok ? weather : { error: weather.error },
    forecast: forecast.ok ? forecast.days : [],
    forecastError: forecast.ok ? undefined : forecast.error,
    cost,
    source: 'DuckDuckGo + Open-Meteo',
    bookingNote: 'این فقط جست‌وجو و مقایسه است — رزرو واقعی (خرید بلیط/هتل) به حساب سایت رزرو + مرحله‌ی پرداخت زنده نیاز دارد که ربات از کداسپیس نمی‌تواند انجامش دهد؛ لینک نتیجه‌ها را خودت برای رزرو باز کن.',
    error: found ? undefined : 'هیچ نتیجه‌ای برای این مقصد پیدا نشد.',
  };
}

module.exports = { planTrip };
