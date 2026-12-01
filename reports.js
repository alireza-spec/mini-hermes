// reports.js — Mini-Hermes v6 scheduled reports.
//
// A report is BUILT from live data at build time — every number is
// freshly fetched, never remembered (the skill file's accuracy rule).
// Kinds: morning (weather + news + dollar), finance (dollar + gold),
// news (live news, topic), sports (live scores + followed teams).
// scheduleReport() builds a preview report NOW (proof the content is
// real) and registers the job in the Scheduler (schedule.js reports);
// at fire time the caller rebuilds with buildReport() and sends it —
// the stored job carries only kind + timing, never stale content.
'use strict';

const live = require('./live');
const knowledge = require('./knowledge');
const sports = require('./sports');

const KINDS = ['morning', 'finance', 'news', 'sports'];

async function buildReport(kind, ctx = {}) {
  const k = String(kind || 'morning').toLowerCase();
  if (!KINDS.includes(k)) return { ok: false, error: `نوع گزارش باید یکی از این‌ها باشد: ${KINDS.join('، ')}.` };
  const fetchImpl = ctx.fetchImpl || fetch;
  const lines = [];
  const sections = {};
  const failures = [];

  if (k === 'morning' || k === 'news') {
    const topic = ctx.topic || (k === 'morning' ? 'ایران' : 'ایران');
    const news = await live.searchNews(topic, fetchImpl);
    if (news.ok) {
      sections.news = (news.results || []).slice(0, 5).map((r) => ({ title: r.title, url: r.url }));
      lines.push('✦ خبرها:');
      sections.news.forEach((r) => lines.push(`- ${r.title}`));
    } else failures.push(`خبر: ${news.error}`);
  }
  if (k === 'morning') {
    const city = ctx.city || 'تهران';
    const w = await live.getWeather(city, fetchImpl);
    if (w.ok) {
      sections.weather = { city: w.city, temperature: w.temperature, description: w.description };
      lines.unshift(`☁ هوای ${w.city}: ${w.temperature} درجه، ${w.description}.`);
    } else failures.push(`آب‌وهوا: ${w.error}`);
    const d = await live.getDollarPrice(fetchImpl);
    if (d.ok) {
      sections.dollar = { priceToman: d.priceToman, dateJalali: d.dateJalali };
      lines.push(`◈ دلار: ${d.priceToman.toLocaleString('fa-IR')} تومان (${d.dateJalali}).`);
    } else failures.push(`دلار: ${d.error}`);
  }
  if (k === 'finance') {
    const [d, g] = await Promise.all([live.getDollarPrice(fetchImpl), live.getGoldPrice(fetchImpl)]);
    if (d.ok) {
      sections.dollar = { priceToman: d.priceToman, dateJalali: d.dateJalali };
      lines.push(`◈ دلار: ${d.priceToman.toLocaleString('fa-IR')} تومان (${d.dateJalali}).`);
    } else failures.push(`دلار: ${d.error}`);
    if (g.ok) {
      sections.gold = { gram18Toman: g.gram18Toman, dateJalali: g.dateJalali };
      lines.push(`◈ طلای ۱۸ عیار (گرم): ${g.gram18Toman.toLocaleString('fa-IR')} تومان (${g.dateJalali}).`);
    } else failures.push(`طلا: ${g.error}`);
  }
  if (k === 'sports') {
    const follows = sports.listFollows(ctx.userId || 0);
    const followed = (follows.ok ? follows.teams : []).map((t) => t.team);
    const scores = await knowledge.liveScores(fetchImpl);
    if (scores.ok) {
      const matches = scores.matches || [];
      const mine = followed.length
        ? matches.filter((m) => followed.some((t) => (m.home || '').includes(t) || (m.away || '').includes(t) || t.includes(m.home || '—') || t.includes(m.away || '—')))
        : matches.slice(0, 8);
      sections.matches = mine.map((m) => ({ league: m.league, home: m.home, away: m.away, homeScore: m.homeScore, awayScore: m.awayScore, status: m.status }));
      sections.source = scores.source;
      lines.push(`⚽ نتیجه‌های زنده (${scores.source}):`);
      sections.matches.forEach((m) => lines.push(`- ${m.home} ${m.homeScore ?? '-'} : ${m.awayScore ?? '-'} ${m.away} (${m.status || m.league})`));
      if (!sections.matches.length) lines.push('- امروز بازی‌ای از تیم‌های دنبال‌شده نیست.');
    } else failures.push(`نتایج زنده: ${scores.error}`);
  }

  if (!lines.length) {
    return { ok: false, kind: k, error: `گزارش «${k}» ساخته نشد — همه‌ی منبع‌ها جواب ندادند: ${failures.join('؛ ')}` };
  }
  if (failures.length) lines.push(`(هشدار: ${failures.join('؛ ')})`);
  return {
    ok: true, kind: k, builtAt: live.tehranNow(), date: live.tehranDate(),
    text: lines.join('\n'), sections, failures,
    note: 'همه‌ی عددها تازه از منبع زنده خوانده شده‌اند؛ چیزی از حافظه نیامده.',
  };
}

async function scheduleReport(scheduler, userId, chatId, kind, minutes, intervalMinutes, ctx = {}) {
  const preview = await buildReport(kind, { ...ctx, userId });
  if (!preview.ok) return preview;
  const job = scheduler.addReport(userId, chatId, kind, minutes, intervalMinutes);
  if (!job.ok) return job;
  return { ok: true, ...job, preview: preview.text, previewSections: preview.sections, note: 'پیش‌نمایش بالا همین حالا از داده‌ی زنده ساخته شد؛ گزارش زمان‌بندی‌شده در زمانش دوباره از اول ساخته و فرستاده می‌شود.' };
}

module.exports = { KINDS, buildReport, scheduleReport };
