// Knowledge tools — Mini-Hermes v3.
//
// One module, five honest sections. Every function takes an injectable
// fetch (default: global fetch) and returns { ok, ... } or
// { ok:false, error } — never throws for a bad response, never invents
// a fact. Sources are legitimate and free; NOTHING here touches a
// pirated source (no Sci-Hub, no paywall bypass, no pirated IPTV).
//
// Probe status, 2026-12-01 from the build VM (see README for the full
// table): OpenAlex OK, PubMed OK, DOAJ OK, MedlinePlus OK,
// radio-browser OK, TMDB proxy OK (search/trending/details), ESPN OK,
// openFDA OK. Semantic Scholar 429 (shared-IP rate limit — handled),
// arXiv + Gutendex empty from this VM (implemented from the documented
// API shape, failure reported honestly). FotMob API 404 + SofaScore 403
// challenge from this VM (implemented from the documented shapes;
// ESPN is the verified live fallback).
//
// v6.1 probe status, 2026-12-01 ~23:30 from the build VM (live curl +
// node fetch, same URLs/headers as the code):
// FotMob DEAD — GET /api/matches?date=20261201 -> HTTP 404, 0 bytes
// (also 404 with a timezone param). SofaScore DEAD — GET
// /api/v1/sport/football/events/live -> HTTP 403, body
// {"error":{"code":403,"reason":"challenge"}}. Both may still work
// from the codespace IP; neither is verified there.
// ESPN ALIVE — scoreboard eng.1 + ger.1 + ger.2 all HTTP 200 with
// real events (eng.1 live: Coventry City 0-0 Ipswich Town, 4';
// ger.1 next: SC Paderborn 07 at Bayern Munich, Fri Dec 4).
// ESPN team route VERIFIED: search v2 resolves "Bayern Munich" ->
// id 132 / ger.1 and "Hertha Berlin" -> id 129 / ger.2; team
// endpoint /ger.1/teams/132 -> Bayern Munich; schedule endpoint
// returns past results (status + scores). Scoreboard takes a single
// ?dates=YYYYMMDD (a date RANGE returns HTTP 400 "Failed to get
// events endpoint"). ROOT CAUSE of the user's ESPN 400 (2026-12-01
// 23:32, "/scores بایرن مونیخ هرتابرلین"): handleScores passed the
// raw team names as the league slug, so ESPN got
// /soccer/<team names>/scoreboard. liveScores now resolves the raw
// text itself — league slug/alias -> league board, anything else ->
// team lookup — and never sends free text as a slug. ESPN is SLOW
// from this VM (~10-15 s per request), so ESPN calls use a 30 s
// timeout; codespace latency still needs a live re-check.
//
// v5 probe status, 2026-12-01 from the build VM:
// WHO GHO OK — Indicator search + latest value verified live
// (IRN life expectancy at birth 2019, both sexes: 77.3 years).
// TMDB TV OK — search/tv, tv details, tv/airing_today all 200 live.
// Transfermarkt search page fetchable by plain curl (HTTP 200, 32
// player rows for "ronaldo"); fixture is a trimmed real fetch.
// SID: curl gets a Cloudflare interstitial only (no results).
// Magiran: HTTP 403 to curl. Civilica / Varzesh3 / Varzesh11 /
// Metrica: unreachable from this VM (connection failure). All five
// are browser-only from here; their parsers are fixture-tested and
// live browser verification in the codespace is still owed.
//
// Env overrides (tests point these at the stub):
//   KNOW_TMDB_BASE, KNOW_OPENALEX_BASE, KNOW_SEMANTIC_BASE,
//   KNOW_ARXIV_BASE, KNOW_PUBMED_BASE, KNOW_DOAJ_BASE,
//   KNOW_OPENFDA_BASE, KNOW_MEDLINE_BASE, KNOW_FOTMOB_BASE,
//   KNOW_SOFASCORE_BASE, KNOW_ESPN_BASE, KNOW_RADIO_BASE,
//   KNOW_MUSICBRAINZ_BASE, KNOW_ITUNES_BASE
'use strict';

const TMDB_BASE = (process.env.KNOW_TMDB_BASE || 'https://family-night-api.alirezadoe8.workers.dev/v1/tmdb').replace(/\/$/, '');
const OPENALEX_BASE = (process.env.KNOW_OPENALEX_BASE || 'https://api.openalex.org').replace(/\/$/, '');
const SEMANTIC_BASE = (process.env.KNOW_SEMANTIC_BASE || 'https://api.semanticscholar.org/graph/v1').replace(/\/$/, '');
const ARXIV_BASE = (process.env.KNOW_ARXIV_BASE || 'http://export.arxiv.org/api').replace(/\/$/, '');
const PUBMED_BASE = (process.env.KNOW_PUBMED_BASE || 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils').replace(/\/$/, '');
const DOAJ_BASE = (process.env.KNOW_DOAJ_BASE || 'https://doaj.org/api').replace(/\/$/, '');
const OPENFDA_BASE = (process.env.KNOW_OPENFDA_BASE || 'https://api.fda.gov').replace(/\/$/, '');
const MEDLINE_BASE = (process.env.KNOW_MEDLINE_BASE || 'https://wsearch.nlm.nih.gov/ws').replace(/\/$/, '');
const FOTMOB_BASE = (process.env.KNOW_FOTMOB_BASE || 'https://www.fotmob.com/api').replace(/\/$/, '');
const SOFASCORE_BASE = (process.env.KNOW_SOFASCORE_BASE || 'https://www.sofascore.com/api/v1').replace(/\/$/, '');
const ESPN_BASE = (process.env.KNOW_ESPN_BASE || 'https://site.api.espn.com/apis/site/v2/sports/soccer').replace(/\/$/, '');
const ESPN_SEARCH_BASE = (process.env.KNOW_ESPN_SEARCH_BASE || 'https://site.web.api.espn.com/apis/search/v2').replace(/\/$/, '');
const ESPN_TIMEOUT_MS = 30000; // ESPN answers slowly from this VM (~10-15 s/req, probed 2026-12-01).
const RADIO_BASE = (process.env.KNOW_RADIO_BASE || 'https://de1.api.radio-browser.info/json').replace(/\/$/, '');
const MUSICBRAINZ_BASE = (process.env.KNOW_MUSICBRAINZ_BASE || 'https://musicbrainz.org/ws/2').replace(/\/$/, '');
const ITUNES_BASE = (process.env.KNOW_ITUNES_BASE || 'https://itunes.apple.com').replace(/\/$/, '');
const WHO_GHO_BASE = (process.env.KNOW_WHO_GHO_BASE || 'https://ghoapi.azureedge.net/api').replace(/\/$/, '');
const SID_BASE = (process.env.KNOW_SID_BASE || 'https://www.sid.ir').replace(/\/$/, '');
const MAGIRAN_BASE = (process.env.KNOW_MAGIRAN_BASE || 'https://www.magiran.com').replace(/\/$/, '');
const CIVILICA_BASE = (process.env.KNOW_CIVILICA_BASE || 'https://civilica.com').replace(/\/$/, '');
const VARZESH3_BASE = (process.env.KNOW_VARZESH3_BASE || 'https://www.varzesh3.com').replace(/\/$/, '');
const TRANSFERMARKT_BASE = (process.env.KNOW_TRANSFERMARKT_BASE || 'https://www.transfermarkt.com').replace(/\/$/, '');

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const TIMEOUT_MS = 15000;

async function fetchJson(url, fetchImpl = fetch, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { headers: { 'user-agent': UA, accept: 'application/json,*/*' }, signal: ctrl.signal });
    if (!res.ok) return { ok: false, status: res.status };
    const text = await res.text();
    try { return { ok: true, json: JSON.parse(text) }; }
    catch { return { ok: false, error: 'پاسخ سرور خوانده نشد.' }; }
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'timeout' : String(err.message || err) };
  } finally { clearTimeout(timer); }
}

async function fetchText(url, fetchImpl = fetch, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { headers: { 'user-agent': UA }, signal: ctrl.signal });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, text: await res.text() };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'timeout' : String(err.message || err) };
  } finally { clearTimeout(timer); }
}

function fail(source, r) {
  const reason = r.status === 429
    ? 'سرویس موقتاً محدود شده (429)؛ چند دقیقه‌ی دیگر دوباره امتحان کن.'
    : r.status ? `سرویس جواب نداد (HTTP ${r.status})` : (r.error || 'ارتباط برقرار نشد');
  return { ok: false, error: reason, source };
}

// ---------------------------------------------------------------------------
// Academic research — OpenAlex, Semantic Scholar, arXiv, PubMed, DOAJ.
// No pirated sources. A paywalled paper is reported as paywalled with
// its abstract + official link, never a pirated copy.
// ---------------------------------------------------------------------------

async function searchPapers(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'موضوع مقاله را بگو.', source: 'OpenAlex' };
  const limit = opts.limit || 5;
  // OpenAlex first (free, no key, generous).
  const r = await fetchJson(
    `${OPENALEX_BASE}/works?search=${encodeURIComponent(q)}&per-page=${limit}`,
    fetchImpl, opts,
  );
  if (r.ok && r.json.results) {
    const papers = r.json.results.map((w) => ({
      title: w.title || 'بدون عنوان',
      authors: (w.authorships || []).slice(0, 4).map((a) => a.author && a.author.display_name).filter(Boolean),
      year: w.publication_year || null,
      venue: (w.primary_location && w.primary_location.source && w.primary_location.source.display_name) || '',
      doi: w.doi || '',
      url: w.doi || w.id || '',
      openAccess: !!(w.open_access && w.open_access.is_oa),
      abstract: w.abstract_inverted_index ? '[چکیده در OpenAlex]' : '',
      citedBy: w.cited_by_count || 0,
      source: 'OpenAlex',
    }));
    if (papers.length) return { ok: true, papers, source: 'OpenAlex' };
  }
  // Fallback: Semantic Scholar (rate-limited on shared IPs — handled).
  const s = await fetchJson(
    `${SEMANTIC_BASE}/paper/search?query=${encodeURIComponent(q)}&fields=title,abstract,authors,year,venue,externalIds,openAccessPdf&limit=${limit}`,
    fetchImpl, opts,
  );
  if (s.ok && s.json.data && s.json.data.length) {
    const papers = s.json.data.map((p) => ({
      title: p.title || 'بدون عنوان',
      authors: (p.authors || []).slice(0, 4).map((a) => a.name).filter(Boolean),
      year: p.year || null,
      venue: p.venue || '',
      doi: (p.externalIds && p.externalIds.DOI) ? `https://doi.org/${p.externalIds.DOI}` : '',
      url: (p.externalIds && p.externalIds.DOI) ? `https://doi.org/${p.externalIds.DOI}` : '',
      openAccess: !!(p.openAccessPdf && p.openAccessPdf.url),
      abstract: p.abstract || '',
      citedBy: 0,
      source: 'Semantic Scholar',
    }));
    return { ok: true, papers, source: 'Semantic Scholar' };
  }
  return fail('OpenAlex / Semantic Scholar', s.ok ? r : s);
}

async function searchArxiv(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'موضوع را بگو.', source: 'arXiv' };
  const r = await fetchText(
    `${ARXIV_BASE}/query?search_query=all:${encodeURIComponent(q)}&max_results=${opts.limit || 5}`,
    fetchImpl, opts,
  );
  if (!r.ok) return fail('arXiv', r);
  const papers = [];
  const entries = r.text.split('<entry>').slice(1);
  for (const e of entries) {
    const tag = (name) => {
      const m = e.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
      return m ? m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
    };
    const title = tag('title');
    if (!title) continue;
    const authors = [...e.matchAll(/<name>([^<]+)<\/name>/g)].map((m) => m[1]);
    const link = (e.match(/<link[^>]*href="([^"]+)"[^>]*rel="alternate"/) || [])[1] || '';
    papers.push({
      title, authors: authors.slice(0, 4),
      year: (tag('published').slice(0, 4)) || null,
      venue: 'arXiv', doi: '', url: link,
      openAccess: true, abstract: tag('summary'), citedBy: 0, source: 'arXiv',
    });
  }
  if (!papers.length) return { ok: false, error: 'در arXiv چیزی پیدا نشد.', source: 'arXiv' };
  return { ok: true, papers, source: 'arXiv' };
}

async function searchPubMed(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'موضوع را بگو.', source: 'PubMed' };
  const es = await fetchJson(
    `${PUBMED_BASE}/esearch.fcgi?db=pubmed&term=${encodeURIComponent(q)}&retmode=json&retmax=${opts.limit || 5}`,
    fetchImpl, opts,
  );
  if (!es.ok || !es.json.esearchresult || !es.json.esearchresult.idlist) return fail('PubMed', es);
  const ids = es.json.esearchresult.idlist;
  if (!ids.length) return { ok: false, error: 'در PubMed چیزی پیدا نشد.', source: 'PubMed' };
  const sm = await fetchJson(
    `${PUBMED_BASE}/esummary.fcgi?db=pubmed&id=${ids.join(',')}&retmode=json`,
    fetchImpl, opts,
  );
  if (!sm.ok || !sm.json.result) return fail('PubMed', sm);
  const papers = ids.map((id) => {
    const d = sm.json.result[id] || {};
    return {
      title: d.title || 'بدون عنوان',
      authors: (d.authors || []).slice(0, 4).map((a) => a.name).filter(Boolean),
      year: (d.pubdate || '').slice(0, 4) || null,
      venue: d.fulljournalname || d.source || '',
      doi: (d.elocationid || '').replace(/^doi:\s*/, '') || '',
      url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
      openAccess: false, abstract: '', citedBy: 0, source: 'PubMed',
    };
  });
  return { ok: true, papers, source: 'PubMed' };
}

async function searchDoaj(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'موضوع را بگو.', source: 'DOAJ' };
  const r = await fetchJson(
    `${DOAJ_BASE}/search/articles/${encodeURIComponent(q)}?pageSize=${opts.limit || 5}`,
    fetchImpl, opts,
  );
  if (!r.ok || !r.json.results) return fail('DOAJ', r);
  const papers = r.json.results.map((x) => {
    const b = x.bibjson || {};
    const doi = (b.identifier || []).find((i) => i.type === 'doi');
    return {
      title: b.title || 'بدون عنوان',
      authors: (b.author || []).slice(0, 4).map((a) => a.name).filter(Boolean),
      year: (b.year || '').toString() || null,
      venue: (b.journal && b.journal.title) || '',
      doi: doi ? `https://doi.org/${doi.id}` : '',
      url: (b.link || []).find((l) => l.type === 'fulltext')?.url || (doi ? `https://doi.org/${doi.id}` : ''),
      openAccess: true, abstract: b.abstract || '', citedBy: 0, source: 'DOAJ',
    };
  });
  if (!papers.length) return { ok: false, error: 'در DOAJ چیزی پیدا نشد.', source: 'DOAJ' };
  return { ok: true, papers, source: 'DOAJ' };
}

// Open textbooks / books: Gutendex (Project Gutenberg). Free, no key.
async function searchBooks(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام کتاب یا نویسنده را بگو.', source: 'Project Gutenberg' };
  const r = await fetchJson(
    `https://gutendex.com/books?search=${encodeURIComponent(q)}`,
    fetchImpl, opts,
  );
  if (!r.ok || !r.json.results) return fail('Project Gutenberg', r);
  const books = r.json.results.slice(0, opts.limit || 5).map((b) => ({
    title: b.title,
    authors: (b.authors || []).map((a) => a.name),
    year: null,
    formats: b.formats || {},
    url: (b.formats && (b.formats['text/html'] || b.formats['application/epub+zip'])) || '',
    source: 'Project Gutenberg',
  }));
  if (!books.length) return { ok: false, error: 'کتابی پیدا نشد.', source: 'Project Gutenberg' };
  return { ok: true, books, source: 'Project Gutenberg' };
}

// ---------------------------------------------------------------------------
// Medical — openFDA drug labels, MedlinePlus topics, PubMed (above).
// SAFETY RULE: information only. Never a diagnosis, never a prescription,
// never a dose change. Every medical answer MUST carry the disclaimer
// (see MEDICAL_DISCLAIMER). The router enforces it; the functions below
// only return label facts.
// ---------------------------------------------------------------------------

const MEDICAL_DISCLAIMER = 'این‌ها اطلاعات عمومی‌اند، نه تشخیص و نه تجویز؛ برای مصرف یا تغییر دوز حتماً با پزشک یا داروساز مشورت کن.';

async function lookupDrug(name, fetchImpl = fetch, opts = {}) {
  const q = String(name || '').trim();
  if (!q) return { ok: false, error: 'نام دارو را بگو.', source: 'openFDA' };
  const r = await fetchJson(
    `${OPENFDA_BASE}/drug/label.json?search=openfda.brand_name:"${encodeURIComponent(q)}"&limit=1`,
    fetchImpl, opts,
  );
  if (!r.ok || !r.json.results || !r.json.results.length) {
    // Try generic name as a second pass.
    const r2 = await fetchJson(
      `${OPENFDA_BASE}/drug/label.json?search=openfda.generic_name:"${encodeURIComponent(q)}"&limit=1`,
      fetchImpl, opts,
    );
    if (!r2.ok || !r2.json.results || !r2.json.results.length) {
      return { ok: false, error: `داروی «${q}» در openFDA پیدا نشد.`, source: 'openFDA' };
    }
    return drugFromLabel(r2.json.results[0]);
  }
  return drugFromLabel(r.json.results[0]);
}

function drugFromLabel(d) {
  const first = (arr) => (Array.isArray(arr) && arr.length ? arr[0] : '');
  const brand = (d.openfda && d.openfda.brand_name && d.openfda.brand_name[0]) || '';
  const generic = (d.openfda && d.openfda.generic_name && d.openfda.generic_name[0]) || '';
  return {
    ok: true,
    source: 'openFDA',
    brand, generic,
    purpose: first(d.purpose),
    indications: first(d.indications_and_usage),
    dosageForms: (d.openfda && d.openfda.dosage_form) || [],
    warnings: first(d.warnings),
    doNotUse: first(d.do_not_use),
    askDoctor: first(d.ask_doctor),
    disclaimer: MEDICAL_DISCLAIMER,
  };
}

async function explainCondition(topic, fetchImpl = fetch, opts = {}) {
  const q = String(topic || '').trim();
  if (!q) return { ok: false, error: 'موضوع را بگو.', source: 'MedlinePlus' };
  const r = await fetchText(
    `${MEDLINE_BASE}/query?db=healthTopics&term=${encodeURIComponent(q)}`,
    fetchImpl, opts,
  );
  if (!r.ok) return fail('MedlinePlus', r);
  const count = (r.text.match(/<count>(\d+)<\/count>/) || [])[1] || '0';
  if (count === '0') return { ok: false, error: `درباره‌ی «${q}» در MedlinePlus چیزی پیدا نشد.`, source: 'MedlinePlus' };
  const docs = [];
  const re = /<document[^>]*url="([^"]+)"[^>]*>\s*<content[^>]*name="title"[^>]*>([^<]+)<\/content>/g;
  let m;
  while ((m = re.exec(r.text)) !== null && docs.length < 5) {
    docs.push({ title: m[2].trim(), url: m[1] });
  }
  return { ok: true, source: 'MedlinePlus', count: Number(count), topics: docs, disclaimer: MEDICAL_DISCLAIMER };
}

// ---------------------------------------------------------------------------
// Cinema / TV / theatre — TMDB through the Family Night proxy (no key).
// Details, cast, ratings, trending. Persian analysis is written by the
// model FROM these fetched facts, never invented.
// ---------------------------------------------------------------------------

const movies = require('./movies'); // v6.1: clean ranking + Jalali year helpers

async function tmdbSearchMovie(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام فیلم یا سریال را بگو.', source: 'TMDB' };
  const params = new URLSearchParams({ query: q, language: 'fa-IR' });
  // v6.1: year filter — TMDB takes a Gregorian year; the caller passes
  // the converted year (movies.parseYear: Jalali 1356 -> 1977).
  if (opts.year) params.set('year', String(opts.year));
  const r = await fetchJson(
    `${TMDB_BASE}/search/movie?${params.toString()}`,
    fetchImpl, opts,
  );
  if (!r.ok || !r.json.results) return fail('TMDB', r);
  const mapped = (r.json.results || []).map((m) => ({
    id: m.id, title: m.title || m.name, originalTitle: m.original_title || m.original_name,
    year: (m.release_date || m.first_air_date || '').slice(0, 4) || null,
    rating: m.vote_average ?? null, votes: m.vote_count ?? 0,
    overview: m.overview || '', poster: m.poster_path || '', source: 'TMDB',
    // v6.1: original language, so the "ایرانیه" refinement can filter
    // on it (fa) without a second call.
    originalLanguage: m.original_language || null,
  }));
  // v6.1: clean ranking — drop empty (0-vote, 0-rating) entries, dedupe
  // by (title + year) keeping the highest votes, exact title matches
  // first, then votes desc. The 1977 "گزارش" now outranks the 2013
  // documentary "عباس کیارستمی: یک گزارش" for the query «گزارش».
  const results = movies.filterRank(mapped, q).slice(0, opts.limit || 5);
  if (!results.length) return { ok: false, error: `«${q}» در TMDB پیدا نشد.`, source: 'TMDB' };
  return { ok: true, results, source: 'TMDB' };
}

// v6.1: TMDB person search — director refinements are typed in Persian
// ("کیارستمی") while credits come back in Latin ("Abbas Kiarostami"),
// so the name is resolved to its Latin form first, then matched
// against tmdbDetails directors (movies.matchDirector).
async function tmdbSearchPerson(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام شخص را بگو.', source: 'TMDB' };
  const r = await fetchJson(
    `${TMDB_BASE}/search/person?query=${encodeURIComponent(q)}&language=fa-IR`,
    fetchImpl, opts,
  );
  if (!r.ok || !r.json.results) return fail('TMDB', r);
  const results = (r.json.results || []).slice(0, opts.limit || 5).map((p) => ({
    id: p.id, name: p.name || '',
    knownFor: (p.known_for || []).map((k) => k.title || k.name || '').filter(Boolean),
    source: 'TMDB',
  }));
  if (!results.length) return { ok: false, error: `«${q}» در TMDB پیدا نشد.`, source: 'TMDB' };
  return { ok: true, results, source: 'TMDB' };
}

async function tmdbDetails(kind, id, fetchImpl = fetch, opts = {}) {
  const k = kind === 'tv' ? 'tv' : 'movie';
  const r = await fetchJson(`${TMDB_BASE}/${k}/${id}?language=fa-IR`, fetchImpl, opts);
  if (!r.ok || r.json.status_code) return fail('TMDB', r);
  const d = r.json;
  const c = await fetchJson(`${TMDB_BASE}/${k}/${id}/credits`, fetchImpl, opts);
  const cast = (c.ok && c.json.cast) ? c.json.cast.slice(0, 8).map((a) => a.name) : [];
  const directors = (c.ok && c.json.crew)
    ? c.json.crew.filter((x) => x.job === 'Director').map((x) => x.name) : [];
  return {
    ok: true, source: 'TMDB',
    id: d.id, title: d.title || d.name, originalTitle: d.original_title || d.original_name,
    year: (d.release_date || d.first_air_date || '').slice(0, 4) || null,
    rating: d.vote_average ?? null, votes: d.vote_count ?? 0,
    runtime: d.runtime || (d.episode_run_time && d.episode_run_time[0]) || null,
    genres: (d.genres || []).map((g) => g.name),
    overview: d.overview || '', tagline: d.tagline || '',
    cast, directors,
    poster: d.poster_path || '', backdrop: d.backdrop_path || '',
  };
}

async function tmdbTrending(fetchImpl = fetch, opts = {}) {
  const r = await fetchJson(`${TMDB_BASE}/trending/movie/week?language=fa-IR`, fetchImpl, opts);
  if (!r.ok || !r.json.results) return fail('TMDB', r);
  const results = r.json.results.slice(0, opts.limit || 10).map((m) => ({
    id: m.id, title: m.title || m.name,
    year: (m.release_date || m.first_air_date || '').slice(0, 4) || null,
    rating: m.vote_average ?? null, votes: m.vote_count ?? 0, source: 'TMDB',
    genreIds: m.genre_ids || [], poster: m.poster_path || '',
  }));
  return { ok: true, results, source: 'TMDB' };
}

// TMDB movie genre ids -> Persian names (as TMDB fa-IR returns them).
// Compared normalised (ZWNJ/spaces stripped) because TMDB writes
// «علمی تخیلی» while other callers write «علمی‌تخیلی».
const TMDB_GENRE_FA = {
  28: 'اکشن', 12: 'ماجراجویی', 16: 'انیمیشن', 35: 'کمدی', 80: 'جنایی',
  99: 'مستند', 18: 'درام', 10751: 'خانوادگی', 14: 'فانتزی', 36: 'تاریخی',
  27: 'ترسناک', 10402: 'موزیک', 9648: 'معمایی', 10749: 'عاشقانه',
  878: 'علمی تخیلی', 10770: 'تلویزیونی', 53: 'هیجان‌انگیز',
  10752: 'جنگی', 37: 'وسترن',
};

function normGenre(s) {
  return String(s || '').replace(/[\u200C\u200D\s]/g, '');
}

// Recommendations ranked by the user's stored taste (memstore.js):
// liked titles are resolved to their TMDB genres/directors (max 5,
// failures tolerated — an unresolvable liked title is skipped, not
// fatal), then weekly trending is scored by genre overlap with the
// liked set (+2 per matched genre) plus a small rating term, so a
// trending title in a liked genre outranks one in a genre the user
// never liked. With no stored taste the raw trending list is
// returned unchanged (tasteUsed:false) — never an empty list.
async function recommendFromTaste(tasteItems, fetchImpl = fetch, opts = {}) {
  const trending = await tmdbTrending(fetchImpl, opts);
  if (!trending.ok) return trending;
  const liked = (tasteItems || []).filter((t) => t && t.liked !== false && t.title).slice(0, 5);
  if (!liked.length) {
    return { ok: true, results: trending.results, source: 'TMDB', tasteUsed: false, note: 'سلیقه‌ای ذخیره نشده؛ ترند هفتگی بدون رتبه‌بندی شخصی برگشت.' };
  }
  const likedGenres = new Set();
  const likedDirectors = new Set();
  const resolvedLiked = [];
  for (const t of liked) {
    const s = await tmdbSearchMovie(t.title, fetchImpl, { limit: 1 });
    if (!s.ok || !s.results.length) continue;
    const d = await tmdbDetails('movie', s.results[0].id, fetchImpl);
    if (!d.ok) continue;
    const genres = d.genres || [];
    genres.forEach((g) => likedGenres.add(normGenre(g)));
    (d.directors || []).forEach((x) => likedDirectors.add(x));
    resolvedLiked.push({ title: t.title, genres, directors: d.directors || [] });
  }
  if (!likedGenres.size) {
    return { ok: true, results: trending.results, source: 'TMDB', tasteUsed: false, note: 'سلیقه‌ی ذخیره‌شده به ژانر TMDB نرسید؛ ترند هفتگی بدون رتبه‌بندی شخصی برگشت.' };
  }
  const scored = trending.results.map((m) => {
    const genres = (m.genreIds || []).map((id) => TMDB_GENRE_FA[id] || '').filter(Boolean);
    const matchedGenres = genres.filter((g) => likedGenres.has(normGenre(g)));
    return {
      ...m, genres, matchedGenres,
      tasteScore: matchedGenres.length * 2 + (m.rating || 0) / 5,
    };
  }).sort((a, b) => (b.tasteScore - a.tasteScore) || ((b.votes || 0) - (a.votes || 0)));
  return {
    ok: true, results: scored, source: 'TMDB', tasteUsed: true,
    likedGenres: [...likedGenres], likedDirectors: [...likedDirectors],
    resolvedLiked,
  };
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Sports — FotMob + SofaScore (unofficial, no key) then ESPN (verified).
// v6.1 probe status from this VM, 2026-12-01 ~23:30: FotMob 404
// (0 bytes), SofaScore 403 challenge — both may work from the
// codespace's IP, but neither is verified; ESPN scoreboard + team
// search + team schedule all HTTP 200 live. The fallback chain
// reports WHICH source answered and which failed; scores from different
// sources are never mixed into one line, and a stale score is never
// presented as live. A team query NEVER goes out as a league slug:
// liveScores resolves raw text first (league slug/alias -> league
// board, anything else -> ESPN team lookup).
// ---------------------------------------------------------------------------

function fotmobDate(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });
  return p.format(d).replace(/-/g, '');
}

function normName(s) {
  return String(s || '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// ESPN league slugs the bot knows. Aliases cover the English name,
// the common Persian name and the slug itself; resolveLeague() maps
// any of them to the slug, and returns null for anything else (so
// free text is never sent to ESPN as a slug — that was the 400).
const ESPN_LEAGUES = {
  'eng.1': ['premier league', 'england', 'لیگ برتر انگلیس', 'لیگ انگلیس', 'انگلیس'],
  'ger.1': ['bundesliga', 'german bundesliga', 'بوندسلیگا', 'لیگ آلمان', 'آلمان'],
  'ger.2': ['2. bundesliga', 'bundesliga 2', 'بوندسلیگا ۲', 'بوندسلیگا 2', 'لیگ دو آلمان'],
  'esp.1': ['la liga', 'laliga', 'لالیگا', 'لیگ اسپانیا', 'اسپانیا'],
  'esp.2': ['laliga 2', 'la liga 2', 'segunda'],
  'ita.1': ['serie a', 'سری آ', 'لیگ ایتالیا', 'ایتالیا'],
  'ita.2': ['serie b', 'سری بی'],
  'fra.1': ['ligue 1', 'لیگ فرانسه', 'فرانسه'],
  'ned.1': ['eredivisie', 'لیگ هلند', 'هلند'],
  'por.1': ['primeira liga', 'لیگ پرتغال', 'پرتغال'],
  'sco.1': ['scottish premiership', 'لیگ اسکاتلند', 'اسکاتلند'],
  'tur.1': ['super lig', 'superlig', 'سوپر لیگ', 'لیگ ترکیه', 'ترکیه'],
  'eng.2': ['championship', 'efl championship', 'چمپیونشیپ'],
  'uefa.champions': ['champions league', 'uefa champions league', 'ucl', 'لیگ قهرمانان', 'لیگ قهرمانان اروپا'],
  'uefa.europa': ['europa league', 'uefa europa league', 'لیگ اروپا'],
  'uefa.europa.conf': ['conference league', 'uefa conference league', 'لیگ کنفرانس'],
};

// League names as ESPN's search API reports them in `subtitle`.
const ESPN_LEAGUE_NAMES = {
  'Bundesliga': 'ger.1', '2. Bundesliga': 'ger.2', 'Premier League': 'eng.1',
  'LaLiga': 'esp.1', 'LALIGA': 'esp.1', 'LaLiga 2': 'esp.2', 'Serie A': 'ita.1', 'Serie B': 'ita.2',
  'Ligue 1': 'fra.1', 'Eredivisie': 'ned.1', 'Primeira Liga': 'por.1',
  'Scottish Premiership': 'sco.1', 'Süper Lig': 'tur.1', 'Championship': 'eng.2',
  'UEFA Champions League': 'uefa.champions', 'UEFA Europa League': 'uefa.europa',
  'UEFA Conference League': 'uefa.europa.conf',
};

// Team-name aliases (Persian + English short forms) -> the English
// name ESPN search understands. Only the QUERY string is mapped here;
// the team id + league come from ESPN itself (search) or from
// KNOWN_TEAMS below, whose ids were verified live 2026-12-01.
const TEAM_ALIASES = {
  'بایرن مونیخ': 'Bayern Munich', 'بایرن': 'Bayern Munich', 'bayern': 'Bayern Munich',
  'bayern munich': 'Bayern Munich', 'bayern munchen': 'Bayern Munich',
  'هرتا برلین': 'Hertha Berlin', 'هرتابرلین': 'Hertha Berlin', 'هرتا': 'Hertha Berlin',
  'hertha berlin': 'Hertha Berlin', 'hertha': 'Hertha Berlin',
  'دورتموند': 'Borussia Dortmund', 'بورسیا دورتموند': 'Borussia Dortmund',
  'borussia dortmund': 'Borussia Dortmund', 'dortmund': 'Borussia Dortmund',
  'رئال مادرید': 'Real Madrid', 'رئال': 'Real Madrid', 'real madrid': 'Real Madrid',
  'بارسلونا': 'Barcelona', 'بارسا': 'Barcelona', 'barcelona': 'Barcelona', 'barca': 'Barcelona',
  'لیورپول': 'Liverpool', 'liverpool': 'Liverpool',
  'منچستر سیتی': 'Manchester City', 'من سیتی': 'Manchester City',
  'manchester city': 'Manchester City', 'man city': 'Manchester City',
  'منچستر یونایتد': 'Manchester United', 'من یونایتد': 'Manchester United',
  'manchester united': 'Manchester United', 'man utd': 'Manchester United',
  'آرسنال': 'Arsenal', 'arsenal': 'Arsenal',
  'چلسی': 'Chelsea', 'chelsea': 'Chelsea',
  'یوونتوس': 'Juventus', 'یووه': 'Juventus', 'juventus': 'Juventus', 'juve': 'Juventus',
  'اینتر': 'Inter Milan', 'اینترمیلان': 'Inter Milan', 'inter milan': 'Inter Milan', 'inter': 'Inter Milan',
  'میلان': 'AC Milan', 'آث میلان': 'AC Milan', 'ac milan': 'AC Milan', 'milan': 'AC Milan',
  'پاری سن ژرمن': 'Paris Saint-Germain', 'پاریس': 'Paris Saint-Germain',
  'paris saint-germain': 'Paris Saint-Germain', 'psg': 'Paris Saint-Germain',
  'لایپزیگ': 'RB Leipzig', 'rb leipzig': 'RB Leipzig', 'leipzig': 'RB Leipzig',
  'لورکوزن': 'Bayer Leverkusen', 'بایر لورکوزن': 'Bayer Leverkusen',
  'bayer leverkusen': 'Bayer Leverkusen', 'leverkusen': 'Bayer Leverkusen',
  'تاتنهام': 'Tottenham Hotspur', 'tottenham': 'Tottenham Hotspur', 'spurs': 'Tottenham Hotspur',
  'ناپولی': 'Napoli', 'napoli': 'Napoli',
  'رم': 'Roma', 'roma': 'Roma',
  'آژاکس': 'Ajax', 'ajax': 'Ajax',
  'پورتو': 'Porto', 'porto': 'Porto',
  'بنفیکا': 'Benfica', 'benfica': 'Benfica',
  'سلتیک': 'Celtic', 'celtic': 'Celtic',
  'گالاتاسرای': 'Galatasaray', 'galatasaray': 'Galatasaray',
  'فنرباغچه': 'Fenerbahce', 'fenerbahce': 'Fenerbahce',
};

// Team ids verified live against ESPN search v2, 2026-12-01 (id from
// the search result uid s:600~t:<id>, league from defaultLeagueSlug).
// Fast path only — an unknown team falls back to the live search.
const KNOWN_TEAMS = {
  'bayern munich': { id: '132', league: 'ger.1', name: 'Bayern Munich' },
  'hertha berlin': { id: '129', league: 'ger.2', name: 'Hertha Berlin' },
  'borussia dortmund': { id: '124', league: 'ger.1', name: 'Borussia Dortmund' },
  'real madrid': { id: '86', league: 'esp.1', name: 'Real Madrid' },
  'barcelona': { id: '83', league: 'esp.1', name: 'Barcelona' },
  'liverpool': { id: '364', league: 'eng.1', name: 'Liverpool' },
  'manchester city': { id: '382', league: 'eng.1', name: 'Manchester City' },
  'manchester united': { id: '360', league: 'eng.1', name: 'Manchester United' },
  'arsenal': { id: '359', league: 'eng.1', name: 'Arsenal' },
  'chelsea': { id: '363', league: 'eng.1', name: 'Chelsea' },
  'juventus': { id: '111', league: 'ita.1', name: 'Juventus' },
  'inter milan': { id: '110', league: 'ita.1', name: 'Internazionale' },
  'ac milan': { id: '103', league: 'ita.1', name: 'AC Milan' },
  'paris saint-germain': { id: '160', league: 'fra.1', name: 'Paris Saint-Germain' },
  'rb leipzig': { id: '11420', league: 'ger.1', name: 'RB Leipzig' },
  'bayer leverkusen': { id: '131', league: 'ger.1', name: 'Bayer Leverkusen' },
  'tottenham hotspur': { id: '367', league: 'eng.1', name: 'Tottenham Hotspur' },
  'napoli': { id: '114', league: 'ita.1', name: 'Napoli' },
};

function resolveLeague(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (ESPN_LEAGUES[s]) return s;
  const q = normName(s);
  if (!q) return null;
  for (const [slug, aliases] of Object.entries(ESPN_LEAGUES)) {
    if (aliases.some((a) => normName(a) === q)) return slug;
  }
  return null;
}

// Greedily match known team aliases inside free text, longest first,
// so "بایرن مونیخ هرتابرلین" -> ["Bayern Munich", "Hertha Berlin"]
// and "اینترمیلان" does not also match "میلان". Returns [] when
// nothing matches (caller then treats the whole text as one name).
function splitTeamNames(raw) {
  let rest = String(raw || '');
  const found = [];
  const keys = Object.keys(TEAM_ALIASES).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    const idx = rest.toLowerCase().indexOf(key.toLowerCase());
    if (idx === -1) continue;
    const name = TEAM_ALIASES[key];
    if (!found.includes(name)) found.push(name);
    rest = `${rest.slice(0, idx)} ${rest.slice(idx + key.length)}`;
  }
  return found;
}

async function fotmobMatches(dateStr, fetchImpl = fetch, opts = {}) {
  const r = await fetchJson(`${FOTMOB_BASE}/matches?date=${dateStr || fotmobDate()}`, fetchImpl, opts);
  if (!r.ok || !r.json.leagues) return fail('FotMob', r);
  const matches = [];
  for (const league of r.json.leagues) {
    for (const m of league.matches || []) {
      matches.push({
        league: league.name, country: league.ccode || '',
        home: m.home && m.home.name, away: m.away && m.away.name,
        homeScore: m.home && m.home.score, awayScore: m.away && m.away.score,
        status: (m.status && (m.status.reason || m.status.liveTime)) || '',
        time: (m.time || '').toString(),
        source: 'FotMob',
      });
    }
  }
  return { ok: true, matches, source: 'FotMob' };
}

async function sofascoreLive(fetchImpl = fetch, opts = {}) {
  const r = await fetchJson(`${SOFASCORE_BASE}/sport/football/events/live`, fetchImpl, opts);
  if (!r.ok || !r.json.events) return fail('SofaScore', r);
  const matches = r.json.events.slice(0, 50).map((e) => ({
    league: (e.tournament && e.tournament.name) || '',
    country: (e.tournament && e.tournament.category && e.tournament.category.name) || '',
    home: e.homeTeam && e.homeTeam.name, away: e.awayTeam && e.awayTeam.name,
    homeScore: e.homeScore && e.homeScore.current, awayScore: e.awayScore && e.awayScore.current,
    status: (e.status && e.status.description) || '',
    time: '',
    source: 'SofaScore',
  }));
  return { ok: true, matches, source: 'SofaScore' };
}

// ESPN score: a plain string on the scoreboard, an object
// {value, displayValue} on the team schedule. Both are real.
function espnScoreOf(c) {
  if (!c || c.score == null) return null;
  const s = c.score;
  if (typeof s === 'string') return s;
  if (typeof s === 'object') return s.displayValue != null ? String(s.displayValue) : (s.value != null ? String(s.value) : null);
  return String(s);
}

function espnMatchState(e, comp) {
  const st = (e && e.status && e.status.type) || (comp && comp.status && comp.status.type) || {};
  return { state: st.state || '', detail: st.detail || st.description || '', shortDetail: st.shortDetail || '' };
}

// One parser for scoreboard + schedule events. kind is honest:
// live (in) / upcoming (pre) / final (post) — never relabelled.
function parseEspnEvents(json, fallbackLeague) {
  const leagueName = (json.leagues && json.leagues[0] && json.leagues[0].name) || fallbackLeague || '';
  return (json.events || []).map((e) => {
    const comp = (e.competitions && e.competitions[0]) || {};
    const home = (comp.competitors || []).find((c) => c.homeAway === 'home') || {};
    const away = (comp.competitors || []).find((c) => c.homeAway === 'away') || {};
    const { state, detail } = espnMatchState(e, comp);
    const kind = state === 'in' ? 'live' : state === 'post' ? 'final' : 'upcoming';
    // ESPN ships '0' placeholders on pre-match events. A match that
    // has not started has NO score yet — null it so the handler prints
    // '-' instead of a fake 0-0. Live and final scores stay as-is.
    const scoreOrNull = (c) => (kind === 'upcoming' ? null : espnScoreOf(c));
    return {
      league: (e.league && e.league.name) || leagueName,
      leagueSlug: (e.league && e.league.slug) || fallbackLeague || '',
      country: '',
      home: (home.team && home.team.displayName) || '',
      away: (away.team && away.team.displayName) || '',
      homeId: String((home.team && home.team.id) || home.id || ''),
      awayId: String((away.team && away.team.id) || away.id || ''),
      homeScore: scoreOrNull(home),
      awayScore: scoreOrNull(away),
      status: detail,
      time: e.date || '',
      date: e.date || '',
      state, kind,
      source: 'ESPN',
    };
  });
}

async function espnScoreboard(league = 'eng.1', fetchImpl = fetch, opts = {}) {
  const slug = String(league || 'eng.1').trim().toLowerCase();
  if (!/^[a-z0-9]+(\.[a-z0-9]+)?$/.test(slug)) {
    return { ok: false, error: `لیگ «${league}» برای ESPN معتبر نیست.`, source: 'ESPN' };
  }
  const espnOpts = { ...opts, timeoutMs: opts.timeoutMs || ESPN_TIMEOUT_MS };
  // Today's board first (dates=YYYYMMDD, Tehran date). A date RANGE
  // is rejected by ESPN with HTTP 400, so days are fetched one by one.
  // opts.dates === null skips straight to the default board (the
  // nearest matchday); opts.datesOnly returns today's board even when
  // it is empty. Without dates= the board shows the nearest matchday
  // (today when there are matches, otherwise the next one).
  if (opts.dates !== null) {
    const dates = opts.dates || fotmobDate();
    const today = await fetchJson(`${ESPN_BASE}/${slug}/scoreboard?dates=${dates}`, fetchImpl, espnOpts);
    if (today.ok && today.json.events) {
      const matches = parseEspnEvents(today.json, slug);
      if (matches.length || opts.datesOnly) return { ok: true, matches, source: 'ESPN' };
    } else if (today.status) {
      return fail('ESPN', today);
    }
    // No matches today (or an empty board): fall through to the
    // default board below instead of reporting "nothing".
  }
  const r = await fetchJson(`${ESPN_BASE}/${slug}/scoreboard`, fetchImpl, espnOpts);
  if (!r.ok || !r.json.events) return fail('ESPN', r);
  return { ok: true, matches: parseEspnEvents(r.json, slug), source: 'ESPN' };
}

const ESPN_TOP_LEAGUES = new Set(Object.keys(ESPN_LEAGUES));

async function espnSearchTeam(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام تیم را بگو.', source: 'ESPN' };
  const english = TEAM_ALIASES[q] || TEAM_ALIASES[q.toLowerCase()] || TEAM_ALIASES[normName(q)] || q;
  const known = KNOWN_TEAMS[normName(english)];
  if (known) {
    return { ok: true, team: { name: known.name, id: known.id, league: known.league }, source: 'ESPN' };
  }
  const espnOpts = { ...opts, timeoutMs: opts.timeoutMs || ESPN_TIMEOUT_MS };
  const r = await fetchJson(`${ESPN_SEARCH_BASE}?query=${encodeURIComponent(english)}`, fetchImpl, espnOpts);
  if (!r.ok || !r.json.results) return fail('ESPN', r);
  const teams = [];
  for (const res of r.json.results || []) {
    if (res.type !== 'team') continue;
    for (const c of res.contents || []) teams.push(c);
  }
  const isYouthOrWomen = (c) => /women|ladies|\bII\b|U1[789]|U2[01]|youth|reserves/i.test(`${c.displayName || ''} ${c.subtitle || ''} ${c.defaultLeagueSlug || ''}`);
  const leagueOf = (c) => c.defaultLeagueSlug || ESPN_LEAGUE_NAMES[c.subtitle] || '';
  const usable = teams.filter((c) => !isYouthOrWomen(c) && ESPN_TOP_LEAGUES.has(leagueOf(c)));
  if (!usable.length) return { ok: false, error: `تیم «${q}» در ESPN پیدا نشد.`, source: 'ESPN' };
  const exact = usable.find((c) => normName(c.displayName) === normName(english));
  const pick = exact || usable[0];
  const id = String((pick.uid || '').split('~t:')[1] || '');
  if (!id) return { ok: false, error: `تیم «${q}» در ESPN پیدا نشد.`, source: 'ESPN' };
  return { ok: true, team: { name: pick.displayName, id, league: leagueOf(pick), leagueName: pick.subtitle || '' }, source: 'ESPN' };
}

async function espnTeamSchedule(league, teamId, fetchImpl = fetch, opts = {}) {
  const slug = String(league || '').trim().toLowerCase();
  const id = String(teamId || '').trim();
  if (!slug || !id) return { ok: false, error: 'لیگ یا شناسه‌ی تیم مشخص نیست.', source: 'ESPN' };
  const espnOpts = { ...opts, timeoutMs: opts.timeoutMs || ESPN_TIMEOUT_MS };
  const r = await fetchJson(`${ESPN_BASE}/${slug}/teams/${id}/schedule`, fetchImpl, espnOpts);
  if (!r.ok || !r.json.events) return fail('ESPN', r);
  return { ok: true, matches: parseEspnEvents(r.json, slug), source: 'ESPN' };
}

// One team's live / next / last match from ESPN, all labelled honestly:
// live -> the match in progress now; next -> the next scheduled match
// (score shown as '-', never invented); last -> the most recent
// finished match. A future or past match is never called live.
async function espnTeamMatches(query, fetchImpl = fetch, opts = {}) {
  const resolved = await espnSearchTeam(query, fetchImpl, opts);
  if (!resolved.ok) return { ...resolved, source: 'ESPN' };
  const team = resolved.team;
  const espnOpts = { ...opts, timeoutMs: opts.timeoutMs || ESPN_TIMEOUT_MS };
  const todayStr = opts.date || fotmobDate();
  const [today, nearest, sched] = await Promise.all([
    espnScoreboard(team.league, fetchImpl, { ...espnOpts, dates: todayStr, datesOnly: true }),
    espnScoreboard(team.league, fetchImpl, { ...espnOpts, dates: null }),
    espnTeamSchedule(team.league, team.id, fetchImpl, espnOpts),
  ]);
  const failed = [];
  if (!today.ok) failed.push(`ESPN today: ${today.error}`);
  if (!nearest.ok) failed.push(`ESPN board: ${nearest.error}`);
  if (!sched.ok) failed.push(`ESPN schedule: ${sched.error}`);
  const isTeam = (m) => String(m.homeId) === String(team.id) || String(m.awayId) === String(team.id)
    || normName(m.home).includes(normName(team.name)) || normName(m.away).includes(normName(team.name));
  const live = (today.ok ? today.matches : []).filter((m) => m.kind === 'live' && isTeam(m));
  const next = (nearest.ok ? nearest.matches : []).filter((m) => m.kind === 'upcoming' && isTeam(m))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0] || null;
  const last = (sched.ok ? sched.matches : []).filter((m) => m.kind === 'final' && isTeam(m))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null;
  const kind = live.length ? 'live' : next ? 'next' : last ? 'last' : 'none';
  const matches = live.length ? live : next ? [next] : last ? [last] : [];
  if (!matches.length) {
    return { ok: false, error: `برای «${team.name}» نه بازی زنده‌ای هست، نه بازی بعدی و نه نتیجه‌ای.`, failed, source: 'ESPN', team, kind };
  }
  const note = kind === 'live' ? 'زنده' : kind === 'next' ? 'بازی بعدی (هنوز شروع نشده)' : 'آخرین بازی (تمام‌شده)';
  return { ok: true, matches, team, live, next, last, kind, note, failed, source: 'ESPN' };
}

// A team query — one team, or several named in one message
// ("بایرن مونیخ هرتابرلین"). Each team is resolved on ESPN and
// reported with its own live/next/last match; failures are named.
async function liveScoresForTeams(query, fetchImpl = fetch, opts = {}) {
  const names = splitTeamNames(query);
  const targets = names.length ? names : [String(query || '').trim()];
  const settled = await Promise.all(targets.map((name) => espnTeamMatches(name, fetchImpl, opts)));
  const results = [];
  const failed = [];
  for (let i = 0; i < settled.length; i++) {
    if (settled[i].ok) results.push(settled[i]);
    else failed.push(`${targets[i]}: ${settled[i].error}`);
  }
  if (!results.length) return { ok: false, error: 'هیچ تیمی پیدا نشد.', failed, source: 'ESPN' };
  const matches = results.flatMap((r) => r.matches);
  const teams = results.map((r) => ({ name: r.team.name, id: r.team.id, league: r.team.league, kind: r.kind, live: r.live, next: r.next, last: r.last }));
  return { ok: true, matches, teams, kind: results.length === 1 ? results[0].kind : 'mixed', source: 'ESPN', failed };
}

// Fallback chain: FotMob -> SofaScore -> ESPN. Returns the first source
// that answers WITH matches, plus the list of sources that failed
// (named honestly). The raw query is resolved first: a league slug or
// league alias goes down the league chain; anything else is a team
// query and goes to the ESPN team lookup — free text is never sent
// to ESPN as a league slug (that produced the HTTP 400).
async function liveScores(fetchImpl = fetch, opts = {}) {
  const raw = String(opts.team || opts.query || opts.league || '').trim();
  const league = resolveLeague(raw);
  if (!league && raw) {
    return liveScoresForTeams(raw, fetchImpl, opts);
  }
  const failed = [];
  const fm = await fotmobMatches(opts.date, fetchImpl, opts);
  if (fm.ok && fm.matches && fm.matches.length) return { ...fm, failed };
  failed.push(`FotMob: ${fm.ok ? 'بدون بازی امروز' : fm.error}`);
  const ss = await sofascoreLive(fetchImpl, opts);
  if (ss.ok && ss.matches && ss.matches.length) return { ...ss, failed };
  failed.push(`SofaScore: ${ss.ok ? 'بدون بازی زنده' : ss.error}`);
  const espn = await espnScoreboard(league || 'eng.1', fetchImpl, opts);
  if (espn.ok) return { ...espn, failed };
  failed.push(`ESPN: ${espn.error}`);
  return { ok: false, error: 'هیچ منبعی نتیجه‌ی زنده نداد.', failed, source: 'FotMob/SofaScore/ESPN' };
}
// ---------------------------------------------------------------------------
// Radio (worldwide) — radio-browser.info, free community directory.
// TV: no pirated streams, ever. The bot gives programme/channel info
// from search/TMDB and says plainly when no legal public stream exists.
// ---------------------------------------------------------------------------

async function searchStations(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  const params = new URLSearchParams({ limit: String(opts.limit || 5), hidebroken: 'true' });
  if (q) params.set('name', q);
  if (opts.country) params.set('country', opts.country);
  if (opts.tag) params.set('tag', opts.tag);
  const r = await fetchJson(`${RADIO_BASE}/stations/search?${params.toString()}`, fetchImpl, opts);
  if (!r.ok || !Array.isArray(r.json)) return fail('radio-browser', r);
  const stations = r.json.map((s) => ({
    name: s.name, url: s.url, homepage: s.homepage || '',
    country: s.country || '', language: s.language || '',
    tags: s.tags || '', bitrate: s.bitrate || 0, codec: s.codec || '',
    votes: s.votes || 0, source: 'radio-browser',
  }));
  if (!stations.length) return { ok: false, error: 'ایستگاهی پیدا نشد.', source: 'radio-browser' };
  return { ok: true, stations, source: 'radio-browser' };
}

async function stationsByCountry(country, fetchImpl = fetch, opts = {}) {
  return searchStations('', fetchImpl, { ...opts, country });
}

// --- Music (free, no key) -------------------------------------------------
// MusicBrainz: artist/album/track metadata + discographies.
// iTunes Search API: 30 s previews (legitimate) + album art.
// HARD RULE: no pirated full audio — the bot never downloads or sends
// full copyrighted tracks from pirate sources. What it can give: 30 s
// previews, official video/stream links, metadata. A request for a
// full copyrighted file gets fullFileRefusal() — plain refusal +
// preview + official links instead.

const FULL_FILE_REFUSAL = 'فایل کامل آهنگ‌های دارای کپی‌رایت را نمی‌توانم بدهم. پیش‌نمایش ۳۰ ثانیه‌ای و لینک رسمی را می‌دهم.';

async function searchMusicBrainz(query, kind, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام آهنگ/خواننده/آلبوم را بگو.' };
  const k = kind || 'recording';
  const params = new URLSearchParams({ query: q, fmt: 'json', limit: String(opts.limit || 5) });
  const r = await fetchJson(`${MUSICBRAINZ_BASE}/${k}?${params.toString()}`, fetchImpl, opts);
  if (!r.ok) return fail('MusicBrainz', r);
  const list = r.json.recordings || r.json.artists || r.json['release-groups'] || r.json.releases || [];
  if (!list.length) return { ok: false, error: 'چیزی پیدا نشد.', source: 'MusicBrainz' };
  const items = list.map((it) => {
    if (k === 'artist') return { kind: 'artist', id: it.id, name: it.name, country: it.country || '', type: it.type || '', source: 'MusicBrainz' };
    if (k === 'release-group' || k === 'release') {
      return { kind: 'album', id: it.id, title: it.title, artist: (it['artist-credit'] || [])[0] ? it['artist-credit'][0].artist.name : '', year: (it['first-release-date'] || '').slice(0, 4), source: 'MusicBrainz' };
    }
    return {
      kind: 'track', id: it.id, title: it.title,
      artist: (it['artist-credit'] || [])[0] ? it['artist-credit'][0].artist.name : '',
      length_ms: it.length || 0, source: 'MusicBrainz',
    };
  });
  return { ok: true, items, source: 'MusicBrainz' };
}

async function musicDiscography(artistMbid, fetchImpl = fetch, opts = {}) {
  const id = String(artistMbid || '').trim();
  if (!id) return { ok: false, error: 'شناسه‌ی خواننده (MusicBrainz ID) را بگو.' };
  const params = new URLSearchParams({ artist: id, fmt: 'json', limit: String(opts.limit || 25) });
  const r = await fetchJson(`${MUSICBRAINZ_BASE}/release-group?${params.toString()}`, fetchImpl, opts);
  if (!r.ok) return fail('MusicBrainz', r);
  const list = r.json['release-groups'] || [];
  if (!list.length) return { ok: false, error: 'آلبومی پیدا نشد.', source: 'MusicBrainz' };
  return {
    ok: true,
    albums: list.map((g) => ({ id: g.id, title: g.title, year: (g['first-release-date'] || '').slice(0, 4), type: (g['primary-type'] || '') })),
    source: 'MusicBrainz',
  };
}

async function itunesSearch(term, kind, fetchImpl = fetch, opts = {}) {
  const q = String(term || '').trim();
  if (!q) return { ok: false, error: 'نام آهنگ/خواننده را بگو.' };
  const params = new URLSearchParams({
    term: q, media: 'music', limit: String(opts.limit || 5),
    country: opts.country || 'US',
  });
  if (kind) params.set('entity', kind); // song | album | musicArtist
  const r = await fetchJson(`${ITUNES_BASE}/search?${params.toString()}`, fetchImpl, opts);
  if (!r.ok) return fail('iTunes', r);
  const list = r.json.results || [];
  if (!list.length) return { ok: false, error: 'چیزی پیدا نشد.', source: 'iTunes' };
  return {
    ok: true,
    items: list.map((it) => ({
      track: it.trackName || '', artist: it.artistName || '', album: it.collectionName || '',
      preview_url: it.previewUrl || '', artwork: it.artworkUrl100 || '',
      genre: it.primaryGenreName || '', release: (it.releaseDate || '').slice(0, 10),
      track_url: it.trackViewUrl || '', source: 'iTunes',
    })),
    source: 'iTunes',
  };
}

// ---------------------------------------------------------------------------
// v5 — WHO Global Health Observatory (free, no key), Persian academic
// sources (SID / Magiran / Civilica, browser-only), Persian +
// international sports sources (Varzesh3 / Transfermarkt), TV
// (TMDB TV endpoints through the same proxy base as movies).
//
// WHO GHO is a real OData API and was verified live from this VM.
// The Persian academic and sports sites have no public API and are
// JS-heavy / bot-guarded, so they go through browse.openPage
// (Playwright). Transfermarkt is the exception: its search page
// answers a plain fetch from this VM, so plain fetch is tried first
// and the browser is the fallback. Every browser-based function takes
// an injectable openPage (opts.openPage) so tests can stub it; when
// the browser is missing the failure is honest, never invented.
// ---------------------------------------------------------------------------

// --- WHO Global Health Observatory ----------------------------------------
// Two-step lookup: (1) find the indicator by name in the Indicator
// entity set, (2) fetch the latest value for a country (default IRN —
// the bot serves an Iranian user; override with opts.country) and
// both sexes (Dim1 SEX_BTSX), falling back to the all-sexes row when
// an indicator has no sex split. Verified live 2026-12-01: "life
// expectancy" -> WHOSIS_000001, IRN 2019 both sexes 77.3 years.

async function lookupWho(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'موضوع سلامت را بگو.', source: 'WHO GHO' };
  const country = String(opts.country || 'IRN').trim().toUpperCase();
  const filter = `contains(IndicatorName,'${q.replace(/'/g, "''")}')`;
  const found = await fetchJson(
    `${WHO_GHO_BASE}/Indicator?$filter=${encodeURIComponent(filter)}&$top=${opts.limit || 5}`,
    fetchImpl, opts,
  );
  if (!found.ok || !found.json.value || !found.json.value.length) return fail('WHO GHO', found);
  const indicator = found.json.value[0];
  const code = indicator.IndicatorCode;
  const name = indicator.IndicatorName;
  const dataUrl = (extraFilter) => {
    const f = `SpatialDim eq '${country}'${extraFilter ? ` and ${extraFilter}` : ''}${opts.year ? ` and TimeDim eq ${Number(opts.year)}` : ''}`;
    return `${WHO_GHO_BASE}/${code}?$filter=${encodeURIComponent(f)}&$top=1&$orderby=${encodeURIComponent('TimeDim desc')}`;
  };
  let d = await fetchJson(dataUrl("Dim1 eq 'SEX_BTSX'"), fetchImpl, opts);
  if (!d.ok || !d.json.value || !d.json.value.length) {
    d = await fetchJson(dataUrl(''), fetchImpl, opts);
  }
  if (!d.ok || !d.json.value || !d.json.value.length) {
    return { ok: false, error: `برای «${name}» داده‌ای برای ${country} پیدا نشد.`, source: 'WHO GHO' };
  }
  const row = d.json.value[0];
  return {
    ok: true,
    source: 'WHO GHO',
    indicator: name,
    indicatorCode: code,
    country: row.SpatialDim || country,
    year: row.TimeDim ?? null,
    value: row.Value || '',
    numericValue: row.NumericValue ?? null,
    low: row.Low ?? null,
    high: row.High ?? null,
    disclaimer: MEDICAL_DISCLAIMER,
  };
}

// --- HTML helpers for the browser-based sources ---------------------------

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}

function stripTags(s) {
  return decodeEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

// Extract <a href="...">title</a> links whose href matches hrefRe.
// Tolerant on purpose: these sites redesign often, and a missed class
// name must not silently drop every result. Nav/footer links are
// filtered out by the href pattern itself.
function extractAnchors(html, hrefRe, base, limit) {
  const out = [];
  const seen = new Set();
  const re = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html || '')) !== null && out.length < (limit || 5)) {
    const href = m[1];
    if (!hrefRe.test(href)) continue;
    const title = stripTags(m[2]);
    if (!title || title.length < 3) continue;
    const url = href.startsWith('http') ? href : base + (href.startsWith('/') ? href : `/${href}`);
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ title, url });
  }
  return out;
}

// SID: results link to /paper/<id>/... ; Magiran: /paper/<id> ;
// Civilica: /doc/<id>/... ; Varzesh3: /news/<id>/...
function parseSidHtml(html) {
  return extractAnchors(html, /\/paper\/\d+/, SID_BASE, 5)
    .map((p) => ({ ...p, source: 'SID' }));
}

function parseMagiranHtml(html) {
  return extractAnchors(html, /\/paper\/\d+/, MAGIRAN_BASE, 5)
    .map((p) => ({ ...p, source: 'Magiran' }));
}

function parseCivilicaHtml(html) {
  return extractAnchors(html, /\/doc\/\d+/, CIVILICA_BASE, 5)
    .map((p) => ({ ...p, source: 'Civilica' }));
}

function parseVarzesh3Html(html) {
  return extractAnchors(html, /\/news\/\d+/, VARZESH3_BASE, 5)
    .map((p) => ({ ...p, source: 'Varzesh3' }));
}

// Run a search through the headless browser and parse its HTML.
// openPage comes from opts.openPage (tests stub it) or browse.js.
// A blocked page (captcha / Cloudflare) is reported as blocked with
// its kind — never as "no results".
async function searchViaBrowser(url, parse, source, opts = {}) {
  const openPage = opts.openPage || require('./browse').openPage;
  const res = await openPage(url, { html: true });
  if (!res.ok) {
    if (res.blocked) return { ok: false, blocked: true, kind: res.kind, error: res.error || 'صفحه چالش امنیتی نشان می‌دهد.', source };
    return { ok: false, error: res.error || 'صفحه باز نشد.', source };
  }
  const items = parse(res.html || '');
  if (!items.length) return { ok: false, error: `در ${source} چیزی پیدا نشد (ممکن است صفحه عوض شده باشد).`, source };
  return { ok: true, items, source };
}

async function searchSid(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'موضوع مقاله را بگو.', source: 'SID' };
  return searchViaBrowser(`${SID_BASE}/search?q=${encodeURIComponent(q)}`, parseSidHtml, 'SID', opts);
}

async function searchMagiran(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'موضوع مقاله را بگو.', source: 'Magiran' };
  return searchViaBrowser(`${MAGIRAN_BASE}/search?keywords=${encodeURIComponent(q)}`, parseMagiranHtml, 'Magiran', opts);
}

async function searchCivilica(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'موضوع مقاله را بگو.', source: 'Civilica' };
  return searchViaBrowser(`${CIVILICA_BASE}/search/?q=${encodeURIComponent(q)}`, parseCivilicaHtml, 'Civilica', opts);
}

async function searchVarzesh3(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'موضوع ورزشی را بگو.', source: 'Varzesh3' };
  return searchViaBrowser(`${VARZESH3_BASE}/search?q=${encodeURIComponent(q)}`, parseVarzesh3Html, 'Varzesh3', opts);
}

// --- Transfermarkt ---------------------------------------------------------
// Search results are a <table class="items">: one row per player with
// name + profile link (td.hauptlink), position (first plain
// td.zentriert), club (inline-table second row), age (first numeric
// td.zentriert), nationality (flag img title), market value
// (td.rechts.hauptlink). Parser verified against a real fetch
// (test/fixtures/transfermarkt-search-ronaldo.html, trimmed live page).
// Plain fetch works from this VM, so it is tried first; the browser
// is the fallback when the fetch fails or parses to nothing.

function parseTransfermarktHtml(html) {
  const players = [];
  const chunks = String(html || '').split(/(?=<tr class="(?:odd|even)">)/).slice(1);
  for (const row of chunks) {
    if (players.length >= 10) break;
    const nameM = row.match(/<td class="hauptlink"><a[^>]*title="([^"]+)"[^>]*href="([^"]+)"/);
    if (!nameM) continue;
    const name = stripTags(nameM[1]);
    const profile = nameM[2].startsWith('http') ? nameM[2] : TRANSFERMARKT_BASE + nameM[2];
    const posM = row.match(/<td class="zentriert">([A-Za-z]{1,4})<\/td>/);
    const clubM = row.match(/<tr><td><a[^>]*title="([^"]+)"[^>]*href="([^"]+)">/)
      || row.match(/<tr><td>([^<]+)<\/td><\/tr>/);
    const ageM = row.match(/<td class="zentriert">(\d{1,3})<\/td>/);
    const natM = row.match(/<img[^>]*title="([^"]+)"[^>]*class="flaggenrahmen"/);
    const valM = row.match(/<td class="rechts hauptlink">([^<]*)<\/td>/);
    players.push({
      name,
      profile,
      position: posM ? posM[1] : '',
      club: clubM ? stripTags(clubM[1]) : '',
      age: ageM ? Number(ageM[1]) : null,
      nationality: natM ? natM[1] : '',
      marketValue: valM ? stripTags(valM[1]) : '',
      source: 'Transfermarkt',
    });
  }
  return players;
}

async function searchTransfermarkt(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام بازیکن را بگو.', source: 'Transfermarkt' };
  const url = `${TRANSFERMARKT_BASE}/schnellsuche/ergebnis/schnellsuche?query=${encodeURIComponent(q)}`;
  const r = await fetchText(url, fetchImpl, opts);
  if (r.ok) {
    const players = parseTransfermarktHtml(r.text);
    if (players.length) return { ok: true, players, source: 'Transfermarkt' };
  }
  // Plain fetch failed or parsed to nothing (bot challenge / layout
  // change) — try the browser, which the user can also drive by hand.
  const viaBrowser = await searchViaBrowser(url, parseTransfermarktHtml, 'Transfermarkt', opts);
  if (viaBrowser.ok) return { ok: true, players: viaBrowser.items, source: 'Transfermarkt' };
  if (viaBrowser.blocked) return viaBrowser;
  return { ok: false, error: `در Transfermarkt چیزی پیدا نشد.${r.ok ? '' : ' (دسترسی مستقیم هم جواب نداد)'}`, source: 'Transfermarkt' };
}

// --- TV (TMDB, same proxy base as movies) ----------------------------------
// tmdbSearchMovie covers movies; these cover series. tvSchedule is
// "what is on today": TMDB's airing_today lists SHOWS airing today,
// not per-episode times — the note says so, never invent a time.

async function tmdbSearchTv(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام سریال را بگو.', source: 'TMDB' };
  const r = await fetchJson(
    `${TMDB_BASE}/search/tv?query=${encodeURIComponent(q)}&language=fa-IR`,
    fetchImpl, opts,
  );
  if (!r.ok || !r.json.results) return fail('TMDB', r);
  const results = r.json.results.slice(0, opts.limit || 5).map((m) => ({
    id: m.id, title: m.name, originalTitle: m.original_name,
    year: (m.first_air_date || '').slice(0, 4) || null,
    rating: m.vote_average ?? null, votes: m.vote_count ?? 0,
    overview: m.overview || '', poster: m.poster_path || '',
    firstAirDate: m.first_air_date || '', originCountry: m.origin_country || [],
    source: 'TMDB',
  }));
  if (!results.length) return { ok: false, error: `سریال «${q}» در TMDB پیدا نشد.`, source: 'TMDB' };
  return { ok: true, results, source: 'TMDB' };
}

async function tmdbTvDetails(id, fetchImpl = fetch, opts = {}) {
  const r = await fetchJson(`${TMDB_BASE}/tv/${id}?language=fa-IR`, fetchImpl, opts);
  if (!r.ok || r.json.status_code) return fail('TMDB', r);
  const d = r.json;
  const c = await fetchJson(`${TMDB_BASE}/tv/${id}/credits`, fetchImpl, opts);
  const cast = (c.ok && c.json.cast) ? c.json.cast.slice(0, 8).map((a) => a.name) : [];
  return {
    ok: true, source: 'TMDB',
    id: d.id, title: d.name, originalTitle: d.original_name,
    year: (d.first_air_date || '').slice(0, 4) || null,
    rating: d.vote_average ?? null, votes: d.vote_count ?? 0,
    status: d.status || '', firstAirDate: d.first_air_date || '', lastAirDate: d.last_air_date || '',
    seasons: d.number_of_seasons ?? null, episodes: d.number_of_episodes ?? null,
    episodeRuntime: (d.episode_run_time && d.episode_run_time[0]) || null,
    genres: (d.genres || []).map((g) => g.name),
    networks: (d.networks || []).map((n) => n.name),
    creators: (d.created_by || []).map((x) => x.name),
    overview: d.overview || '', tagline: d.tagline || '',
    cast,
    poster: d.poster_path || '', backdrop: d.backdrop_path || '',
  };
}

async function tvSchedule(fetchImpl = fetch, opts = {}) {
  const r = await fetchJson(
    `${TMDB_BASE}/tv/airing_today?language=fa-IR&page=${opts.page || 1}`,
    fetchImpl, opts,
  );
  if (!r.ok || !r.json.results) return fail('TMDB', r);
  const shows = r.json.results.slice(0, opts.limit || 10).map((m) => ({
    id: m.id, title: m.name, originalTitle: m.original_name,
    year: (m.first_air_date || '').slice(0, 4) || null,
    rating: m.vote_average ?? null, votes: m.vote_count ?? 0,
    overview: m.overview || '', poster: m.poster_path || '',
    originCountry: m.origin_country || [],
    source: 'TMDB',
  }));
  if (!shows.length) return { ok: false, error: 'برای امروز سریالی در TMDB نیست.', source: 'TMDB' };
  return { ok: true, shows, note: 'TMDB فقط سریال‌هایی که امروز پخش می‌شوند را می‌دهد، نه ساعت پخش هر قسمت را.', source: 'TMDB' };
}

function fullFileRefusal() {
  return { ok: false, refused: true, error: FULL_FILE_REFUSAL };
}

module.exports = {
  MEDICAL_DISCLAIMER,
  searchPapers,
  searchArxiv,
  searchPubMed,
  searchDoaj,
  searchBooks,
  lookupDrug,
  explainCondition,
  lookupWho,
  searchSid,
  searchMagiran,
  searchCivilica,
  searchVarzesh3,
  searchTransfermarkt,
  parseSidHtml,
  parseMagiranHtml,
  parseCivilicaHtml,
  parseVarzesh3Html,
  parseTransfermarktHtml,
  tmdbSearchMovie,
  tmdbSearchPerson,
  tmdbSearchTv,
  tmdbDetails,
  tmdbTvDetails,
  tmdbTrending,
  recommendFromTaste,
  TMDB_GENRE_FA,
  tvSchedule,
  fotmobMatches,
  sofascoreLive,
  espnScoreboard,
  espnSearchTeam,
  espnTeamSchedule,
  espnTeamMatches,
  liveScoresForTeams,
  resolveLeague,
  splitTeamNames,
  liveScores,
  searchStations,
  stationsByCountry,
  searchMusicBrainz,
  musicDiscography,
  itunesSearch,
  fullFileRefusal,
  FULL_FILE_REFUSAL,
};
