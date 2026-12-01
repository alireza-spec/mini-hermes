// wiki.js — Mini-Hermes v5 Wikipedia lookups (no key).
//
// OpenSearch for search, REST summary for the article extract.
// Used by game-knowledge and sports-knowledge. A fetchImpl is
// injected by callers so tests can stub it; production uses global
// fetch. Answers are the live Wikipedia text, never invented.
'use strict';

const UA = 'MiniHermes/1.0 (https://github.com/alireza-spec/mini-hermes; contact: owner)';

async function fetchJson(url, fetchImpl) {
  const run = fetchImpl || fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await run(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, json: await res.json() };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'timeout' : String((err && err.message) || err) };
  } finally { clearTimeout(timer); }
}

async function searchWiki(query, fetchImpl) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'موضوع جست‌وجو را بگو.', source: 'Wikipedia' };
  const r = await fetchJson(`https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=5&namespace=0&format=json`, fetchImpl);
  if (!r.ok) return { ok: false, error: `ویکی‌پدیا جواب نداد (${r.status || r.error || 'ارتباط برقرار نشد'}).`, source: 'Wikipedia' };
  const titles = r.json[1] || [];
  const urls = r.json[3] || [];
  if (!titles.length) return { ok: false, error: `«${q}» در ویکی‌پدیا پیدا نشد.`, source: 'Wikipedia' };
  return { ok: true, source: 'Wikipedia', results: titles.map((t, i) => ({ title: t, url: urls[i] || '' })) };
}

async function summaryWiki(title, fetchImpl) {
  const t = String(title || '').trim();
  if (!t) return { ok: false, error: 'عنوان مقاله را بگو.', source: 'Wikipedia' };
  const r = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t)}`, fetchImpl);
  if (!r.ok) return { ok: false, error: `مقاله‌ی «${t}» در ویکی‌پدیا خوانده نشد (${r.status || r.error || 'ارتباط برقرار نشد'}).`, source: 'Wikipedia' };
  const j = r.json;
  return { ok: true, source: 'Wikipedia', title: j.title, extract: j.extract || '', url: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || '' };
}

async function wikiLookup(query, fetchImpl) {
  const s = await searchWiki(query, fetchImpl);
  if (!s.ok) return s;
  const top = await summaryWiki(s.results[0].title, fetchImpl);
  if (!top.ok) return { ...s, summaryError: top.error };
  return { ok: true, source: 'Wikipedia', query, results: s.results, top };
}

module.exports = { searchWiki, summaryWiki, wikiLookup };
