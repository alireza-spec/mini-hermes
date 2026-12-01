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

async function tmdbSearchMovie(query, fetchImpl = fetch, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'نام فیلم یا سریال را بگو.', source: 'TMDB' };
  const r = await fetchJson(
    `${TMDB_BASE}/search/movie?query=${encodeURIComponent(q)}&language=fa-IR`,
    fetchImpl, opts,
  );
  if (!r.ok || !r.json.results) return fail('TMDB', r);
  const results = r.json.results.slice(0, opts.limit || 5).map((m) => ({
    id: m.id, title: m.title || m.name, originalTitle: m.original_title || m.original_name,
    year: (m.release_date || m.first_air_date || '').slice(0, 4) || null,
    rating: m.vote_average ?? null, votes: m.vote_count ?? 0,
    overview: m.overview || '', poster: m.poster_path || '', source: 'TMDB',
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
  }));
  return { ok: true, results, source: 'TMDB' };
}

// ---------------------------------------------------------------------------
// Sports — FotMob + SofaScore (unofficial, no key) then ESPN (verified).
// Probe status from this VM, 2026-12-01: FotMob API 404, SofaScore 403
// challenge — both may work from the codespace's IP, but neither is
// verified; ESPN's public scoreboard API works. The fallback chain
// reports WHICH source answered and which failed; scores from different
// sources are never mixed into one line, and a stale score is never
// presented as live.
// ---------------------------------------------------------------------------

function fotmobDate(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });
  return p.format(d).replace(/-/g, '');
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

async function espnScoreboard(league = 'eng.1', fetchImpl = fetch, opts = {}) {
  const r = await fetchJson(`${ESPN_BASE}/${league}/scoreboard`, fetchImpl, opts);
  if (!r.ok || !r.json.events) return fail('ESPN', r);
  const matches = r.json.events.map((e) => {
    const comp = (e.competitions && e.competitions[0]) || {};
    const home = (comp.competitors || []).find((c) => c.homeAway === 'home') || {};
    const away = (comp.competitors || []).find((c) => c.homeAway === 'away') || {};
    return {
      league: (r.json.leagues && r.json.leagues[0] && r.json.leagues[0].name) || league,
      country: '',
      home: (home.team && home.team.displayName) || '', away: (away.team && away.team.displayName) || '',
      homeScore: home.score, awayScore: away.score,
      status: (e.status && e.status.type && e.status.type.detail) || '',
      time: e.date || '',
      source: 'ESPN',
    };
  });
  return { ok: true, matches, source: 'ESPN' };
}

// Fallback chain: FotMob -> SofaScore -> ESPN. Returns the first source
// that answers, plus the list of sources that failed (named honestly).
async function liveScores(fetchImpl = fetch, opts = {}) {
  const failed = [];
  const fm = await fotmobMatches(opts.date, fetchImpl, opts);
  if (fm.ok) return { ...fm, failed };
  failed.push(`FotMob: ${fm.error}`);
  const ss = await sofascoreLive(fetchImpl, opts);
  if (ss.ok) return { ...ss, failed };
  failed.push(`SofaScore: ${ss.error}`);
  const espn = await espnScoreboard(opts.league || 'eng.1', fetchImpl, opts);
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
  tmdbSearchTv,
  tmdbDetails,
  tmdbTvDetails,
  tmdbTrending,
  tvSchedule,
  fotmobMatches,
  sofascoreLive,
  espnScoreboard,
  liveScores,
  searchStations,
  stationsByCountry,
  searchMusicBrainz,
  musicDiscography,
  itunesSearch,
  fullFileRefusal,
  FULL_FILE_REFUSAL,
};
