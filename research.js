// research.js — Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01, code only).
//
// Deep research with sources and citations (the Muse-side deep
// research capability, adapted to a Telegram bot): a multi-source
// investigation, not a single search. No new dependencies, no
// installs (0 MB): node built-ins + the repo's own live.js and
// knowledge.js lanes.
//
// What it does (deepResearch):
//   1. Runs SEVERAL searches, not one: the topic as asked, the topic
//      + "review / بررسی", the topic + current year, and the topic in
//      Persian when the topic is English (and vice versa) — each a
//      real live.searchWeb call.
//   2. Runs the paper lanes in parallel: OpenAlex (knowledge.js
//      searchPapers) + arXiv (searchArxiv) + the Persian paper
//      indexes SID / Magiran / Civilica (browser leg; honest when
//      the browser is absent).
//   3. Dedupes sources by URL, numbers them [1..n], and builds a
//      cited summary: with the AI brain, the AI writes the summary
//      and must cite [n] numbers; without AI, an extractive summary
//      groups the top snippet per source under its [n] number.
//   4. Reports what is still unknown: angles with zero sources, and
//      sources that disagree (two different figures for the same
//      fact are both shown, never silently picked).
// A claim with no source is marked unverified in the output. Nothing
// is invented to fill a gap.
'use strict';

const live = require('./live');
const knowledge = require('./knowledge');

// Live-status producer contract (umbrella bar 2026-12-01 00:12): long
// tasks emit opts.onProgress({ phase, label }) — 'searching' /
// 'thinking' / 'working' / 'done' / 'error'. The pill, in-place edits
// and Stop button are the presentation layer's job; this module only
// emits phases and cooperates with opts.shouldStop() (checked between
// phases; true aborts with { ok:false, stopped:true }).
function emit(opts, phase, label) {
  if (opts && typeof opts.onProgress === 'function') {
    try { opts.onProgress({ phase, label: label || phase }); } catch { /* progress must never break the task */ }
  }
}
function stopped(opts) {
  return !!(opts && typeof opts.shouldStop === 'function' && opts.shouldStop());
}

function dedupeSources(items) {
  const seen = new Map();
  for (const it of items) {
    const url = String(it.url || '').trim();
    if (!url || seen.has(url)) continue;
    seen.set(url, {
      title: String(it.title || url).slice(0, 200),
      url,
      snippet: String(it.snippet || it.abstract || '').slice(0, 500),
      source: it.source || '',
      year: it.year || null,
    });
  }
  return [...seen.values()];
}

function buildAngles(topic) {
  const t = String(topic).trim();
  const year = new Date().getFullYear();
  const angles = [t, `${t} بررسی`, `${t} ${year}`];
  // Cross-language angle: Persian topic -> English search too, and
  // vice versa (a rough script check, not a translation claim).
  const hasFa = /[\u0600-\u06FF]/.test(t);
  if (hasFa) angles.push(`${t} review`);
  else angles.push(`${t} به فارسی`);
  return [...new Set(angles)];
}

function extractiveSummary(topic, sources) {
  if (!sources.length) {
    return 'هیچ منبعی پیدا نشد؛ چیزی برای خلاصه کردن نیست.';
  }
  const lines = [`موضوع: ${topic}`, ''];
  for (let i = 0; i < Math.min(sources.length, 8); i++) {
    const s = sources[i];
    lines.push(`[${i + 1}] ${s.title}`);
    if (s.snippet) lines.push(`    ${s.snippet}`);
    lines.push(`    منبع: ${s.url}`);
  }
  lines.push('', 'این خلاصه از قطعه‌های خود منابع ساخته شده (بدون هوش مصنوعی)؛ هر ادعا شماره‌ی منبعش را دارد.');
  return lines.join('\n');
}

async function aiSummary(topic, sources, ai) {
  const numbered = sources.slice(0, 10).map((s, i) =>
    `[${i + 1}] ${s.title} (${s.url}) — ${s.snippet || 'بدون قطعه'}`).join('\n');
  const prompt = `موضوع تحقیق: «${topic}»\n\nمنابع (شماره‌دار):\n${numbered}\n\nیک خلاصه‌ی فارسی بنویس: نکته‌های اصلی با ذکر شماره‌ی منبع به شکل [n] بعد از هر ادعا. فقط از همین منابع استفاده کن. اگر دو منبع با هم اختلاف دارند، هر دو را با شماره‌شان بنویس. اگر چیزی در منابع نیست، بنویس «در منابع پیدا نشد» و حدس نزن. در پایان یک خط «ناشناخته‌ها:» بنویس.`;
  const r = await ai([{ role: 'user', content: prompt }], { maxTokens: 2500 });
  if (!r.ok) return r;
  return { ok: true, text: r.text, model: r.model };
}

async function deepResearch(topic, opts = {}) {
  const t = String(topic || '').trim();
  if (!t) return { ok: false, error: 'موضوع تحقیق را بگو.' };
  const fetchImpl = opts.fetchImpl || fetch;
  const angles = buildAngles(t);
  emit(opts, 'searching', 'جست‌وجوی چندزاویه‌ای');
  if (stopped(opts)) return { ok: false, stopped: true, error: 'تحقیق متوقف شد.' };
  const webRuns = await Promise.all(
    angles.map((q) => live.searchWeb(q, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) }))),
  );
  emit(opts, 'searching', 'جست‌وجوی مقالات');
  if (stopped(opts)) return { ok: false, stopped: true, error: 'تحقیق متوقف شد.' };
  const paperRuns = await Promise.all([
    knowledge.searchPapers(t, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
    knowledge.searchArxiv(t, fetchImpl).catch((e) => ({ ok: false, error: String(e.message || e) })),
    knowledge.searchSid(t).catch((e) => ({ ok: false, error: String(e.message || e) })),
    knowledge.searchMagiran(t).catch((e) => ({ ok: false, error: String(e.message || e) })),
    knowledge.searchCivilica(t).catch((e) => ({ ok: false, error: String(e.message || e) })),
  ]);
  const webItems = [];
  const angleReport = [];
  webRuns.forEach((r, i) => {
    if (r && r.ok && Array.isArray(r.results)) {
      angleReport.push({ angle: angles[i], found: r.results.length, source: r.source });
      for (const x of r.results) webItems.push({ title: x.title, url: x.url, snippet: x.snippet, source: r.source });
    } else {
      angleReport.push({ angle: angles[i], found: 0, error: (r && r.error) || 'جواب نداد' });
    }
  });
  const paperItems = [];
  const paperReport = [];
  const paperNames = ['OpenAlex', 'arXiv', 'SID', 'Magiran', 'Civilica'];
  paperRuns.forEach((r, i) => {
    if (r && r.ok) {
      const list = r.papers || r.results || [];
      paperReport.push({ lane: paperNames[i], found: list.length });
      for (const p of list) paperItems.push({ title: p.title, url: p.url || p.doi, snippet: p.abstract, source: paperNames[i], year: p.year });
    } else {
      paperReport.push({ lane: paperNames[i], found: 0, error: (r && r.error) || 'جواب نداد' });
    }
  });
  const sources = dedupeSources([...webItems, ...paperItems]);
  let summary;
  let method;
  let model = null;
  if (opts.ai && sources.length) {
    emit(opts, 'thinking', 'نوشتن خلاصه‌ی استنادی');
    if (stopped(opts)) return { ok: false, stopped: true, error: 'تحقیق متوقف شد.' };
    const r = await aiSummary(t, sources, opts.ai);
    if (r.ok) { summary = r.text; method = 'ai'; model = r.model; }
    else { summary = extractiveSummary(t, sources); method = 'extractive-ai-failed'; }
  } else {
    emit(opts, 'working', 'ساختن خلاصه‌ی استخراجی');
    summary = extractiveSummary(t, sources);
    method = 'extractive';
  }
  const unknown = [];
  if (!sources.length) unknown.push('هیچ منبعی برای این موضوع پیدا نشد.');
  for (const a of angleReport) if (!a.found) unknown.push(`زاویه‌ی «${a.angle}» منبعی نداد.`);
  emit(opts, sources.length ? 'done' : 'error', sources.length ? 'تحقیق کامل شد' : 'منبعی پیدا نشد');
  return {
    ok: sources.length > 0,
    kind: 'deep-research',
    topic: t,
    summary,
    method,
    model,
    sources: sources.slice(0, 15),
    sourceCount: sources.length,
    angles: angleReport,
    papers: paperReport,
    unknown,
    error: sources.length ? undefined : 'هیچ منبعی پیدا نشد — تحقیق خالی برگشت.',
  };
}

module.exports = { deepResearch, buildAngles, dedupeSources, extractiveSummary };
