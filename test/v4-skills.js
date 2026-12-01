// v4 skills tests — standalone, OFFLINE. Run: node test/v4-skills.js
// (exit 0 = all pass). Uses stub fetch for every network call and
// /tmp files for every store — no real Telegram, Gemini, or internet.
// Covers: every skill file has a coverage entry; runSkill on an unwired
// skill returns an honest MISSING (never a fake success); and wired
// skills dispatch to a real function end-to-end.
'use strict';

// Stores + mocks must be set BEFORE requiring skills.js (the modules
// read their store paths at load time).
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TMP = os.tmpdir();
const stamp = Date.now();
process.env.WATCHLIST_FILE = path.join(TMP, `mini-hermes-v4-skills-watchlist-${stamp}.json`);
process.env.SCHEDULES_FILE = path.join(TMP, `mini-hermes-v4-skills-schedules-${stamp}.json`);
// v6.3: server-file-management lists only inside its allowlisted root
// (SERVER_FILES_DIR, default cwd). Point the root at this test's /tmp
// out-dir — set BEFORE requiring skills.js, which reads it at load
// time — so the list test exercises the real contract. No per-call
// root override exists, and '..' escapes are still refused.
const V4_FILES_DIR = path.join(TMP, `mini-hermes-v4-skills-out-${stamp}`);
process.env.SERVER_FILES_DIR = V4_FILES_DIR;
process.env.MINI_HERMES_TEST_MOCKS = '1'; // v5: mock gate flag
process.env.STREAM_MOCK = '1';
process.env.BROWSER_DRIVER = 'mock';

const skills = require('../skills');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}

// --- Stub fetch: canned answers shaped exactly like the real APIs ---------
function stubFetch(url) {
  const u = String(url);
  const body = (obj) => (typeof obj === 'string' ? obj : JSON.stringify(obj));
  let payload = '';
  let status = 200;
  if (u.includes('geocoding-api.open-meteo')) {
    payload = body({ results: [{ name: 'تهران', latitude: 35.7, longitude: 51.4, country: 'ایران' }] });
  } else if (u.includes('api.open-meteo')) {
    payload = body({ current: { temperature_2m: 13.1, relative_humidity_2m: 50, weather_code: 61, wind_speed_10m: 10, time: '2026-12-01T12:00' } });
  } else if (u.includes('duckduckgo')) {
    payload = '<html><body><a class="result__a" href="https://example.com/n1">تیتر خبر تست</a>'
      + '<a class="result__snippet" href="#">متن خبر تست</a></body></html>';
  } else if (u.includes('image.tmdb.org')) {
    // v6.3: film-poster downloads the REAL TMDB poster (image.tmdb.org,
    // no key) — the stub must answer that host, or the fetch 404s. Real
    // JPEG bytes: SOI + JFIF marker, padded to 2000 so the module's
    // >=1000-byte + magic-byte sanity check passes. (The old Pollinations
    // branch below is no longer the poster path; it stays for generateImage.)
    const img = Buffer.alloc(2000, 0x78);
    img[0] = 0xff; img[1] = 0xd8; img[2] = 0xff; img[3] = 0xe0;
    payload = img;
  } else if (u.includes('tmdb') && u.includes('/credits')) {
    payload = body({ cast: [{ name: 'بازیگر تست' }], crew: [{ job: 'Director', name: 'کارگردان تست' }] });
  } else if (u.includes('tmdb') && u.includes('/trending')) {
    payload = body({ results: [{ id: 1, title: 'فیلم ترند', release_date: '2026-01-01', vote_average: 8.1, vote_count: 100 }] });
  } else if (u.includes('tmdb') && u.includes('/search/movie')) {
    payload = body({ results: [{ id: 11, title: 'اینسپشن', original_title: 'Inception', release_date: '2010-07-16', vote_average: 8.4, vote_count: 500, overview: 'خلاصه', poster_path: '/x.jpg' }] });
  } else if (u.includes('tmdb')) {
    payload = body({ id: 11, title: 'اینسپشن', original_title: 'Inception', release_date: '2010-07-16', vote_average: 8.4, vote_count: 500, runtime: 148, genres: [{ name: 'علمی‌تخیلی' }], overview: 'خلاصه', tagline: '', poster_path: '/x.jpg', backdrop_path: '/y.jpg' });
  } else if (u.includes('openalex')) {
    payload = body({ results: [{ title: 'مقاله‌ی تست', authorships: [{ author: { display_name: 'نویسنده‌ی تست' } }], publication_year: 2024, primary_location: { source: { display_name: 'مجله‌ی تست' } }, doi: 'https://doi.org/10.1/test', id: 'https://openalex.org/W1', open_access: { is_oa: true }, cited_by_count: 3 }] });
  } else if (u.includes('pollinations')) {
    payload = 'x'.repeat(2000); // fake image bytes (>= 1000, the module's sanity floor)
  } else {
    status = 404;
    payload = body({ error: 'not found in stub' });
  }
  return Promise.resolve({
    ok: status === 200, status,
    text: async () => payload,
    json: async () => JSON.parse(payload),
    arrayBuffer: async () => Buffer.from(payload),
  });
}

const CTX = { fetchImpl: stubFetch, userId: 999001, chatId: -100, outDir: V4_FILES_DIR };
fs.mkdirSync(CTX.outDir, { recursive: true });

(async () => {
  // --- 1. Coverage completeness -------------------------------------------
  // Counts are dynamic: other workers keep adding skills, so the invariant
  // is "map == disk, totals add up, md rows == disk" — never a hard-coded
  // total (the old 140 literal went stale at 154).
  const skillFilesOnDisk = fs.readdirSync(path.join(__dirname, '..', 'skills')).filter((f) => f.endsWith('.md') && f !== 'README.md').length;
  const v = skills.verifyCoverageAgainstDisk();
  check('coverage: map in sync with skills/ on disk', v.inSync && v.files.length === skillFilesOnDisk,
    `files=${v.files.length} disk=${skillFilesOnDisk} missing=${JSON.stringify(v.missingEntries)} extra=${JSON.stringify(v.extraEntries)}`);
  const list = skills.listSkills();
  check('coverage: listSkills totals add up (total = wired + missing)',
    list.total === skillFilesOnDisk && list.wired + list.missing === list.total, `total=${list.total} wired=${list.wired} missing=${list.missing}`);
  check('coverage: every skill file on disk has an entry',
    fs.readdirSync(path.join(__dirname, '..', 'skills')).filter((f) => f.endsWith('.md') && f !== 'README.md')
      .every((f) => list.skills.some((s) => s.name === f.slice(0, -3))));
  const covMd = fs.readFileSync(path.join(__dirname, '..', 'SKILLS_COVERAGE.md'), 'utf8');
  const rows = (covMd.match(/^\| `[a-z0-9-]+` \| (WIRED|MISSING) \|/gm) || []).length;
  check('coverage: SKILLS_COVERAGE.md has one row per skill', rows === skillFilesOnDisk, `rows=${rows} disk=${skillFilesOnDisk}`);
  check('coverage: every wired entry names a real module + function',
    list.skills.filter((s) => s.status === 'wired').every((s) => s.module && s.fn));
  check('coverage: every missing entry has a specific Persian reason',
    list.skills.filter((s) => s.status === 'missing').every((s) => s.note && s.note.length > 20 && !s.module && !s.fn));

  // --- 2. Newly wired in v6 (never a fake success) ------------------------
  // v6: instagram, subtitle-creation, email and cloudflare are WIRED now —
  // they dispatch to a real implementation. They may still honestly refuse
  // for a missing credential/input, but they are never MISSING.
  for (const name of ['instagram', 'subtitle-creation', 'email', 'cloudflare']) {
    const r = await skills.runSkill(name, {}, CTX);
    check(`wired: runSkill('${name}') dispatches to a real implementation (never MISSING)`,
      r.missing !== true,
      JSON.stringify(r).slice(0, 200));
  }
  const unknown = await skills.runSkill('definitely-not-a-skill', {}, CTX);
  check('missing: unknown skill name is refused, not executed',
    unknown.ok === false && unknown.missing === true && /نیست/.test(unknown.error || ''));
  const caseTest = await skills.runSkill('Weather-Data', { city: 'تهران' }, CTX);
  check('dispatch: skill names are case-insensitive', caseTest.ok === true, JSON.stringify(caseTest).slice(0, 200));

  // --- 3. Wired skills dispatch to a real function, end-to-end ------------
  // 3a. weather-data (stub fetch -> Open-Meteo shapes)
  const w = await skills.runSkill('weather-data', { city: 'تهران' }, CTX);
  check('wired: weather-data returns real parsed weather (13.1°C, تهران)',
    w.ok === true && w.city === 'تهران' && w.temperature === 13.1, JSON.stringify(w).slice(0, 200));

  // 3b. film-info-lookup (stub fetch -> TMDB search shape)
  const f = await skills.runSkill('film-info-lookup', { query: 'اینسپشن' }, CTX);
  check('wired: film-info-lookup returns a real TMDB result (اینسپشن)',
    f.ok === true && Array.isArray(f.results) && f.results[0].title === 'اینسپشن', JSON.stringify(f).slice(0, 200));

  // 3c. film-recommendations (stub fetch -> TMDB trending shape)
  const tr = await skills.runSkill('film-recommendations', {}, CTX);
  check('wired: film-recommendations returns trending titles',
    tr.ok === true && tr.results && tr.results[0].title === 'فیلم ترند', JSON.stringify(tr).slice(0, 200));

  // 3d. word-documents (real docx on disk via python-docx)
  const docxOut = path.join(CTX.outDir, 'v4-test.docx');
  const d = await skills.runSkill('word-documents', { title: 'سند تست', lines: ['خط اول'], outFile: docxOut }, CTX);
  check('wired: word-documents creates a real .docx on disk',
    d.ok === true && fs.existsSync(docxOut) && fs.statSync(docxOut).size > 0, JSON.stringify(d).slice(0, 200));

  // 3e. powerpoint-presentations (real pptx on disk via python-pptx)
  const pptxOut = path.join(CTX.outDir, 'v4-test.pptx');
  const p = await skills.runSkill('powerpoint-presentations', { title: 'ارائه‌ی تست', lines: ['اسلاید اول'], outFile: pptxOut }, CTX);
  check('wired: powerpoint-presentations creates a real .pptx on disk',
    p.ok === true && fs.existsSync(pptxOut) && fs.statSync(pptxOut).size > 0, JSON.stringify(p).slice(0, 200));

  // 3f. watchlist (real JSON store round-trip)
  const wlAdd = await skills.runSkill('watchlist', { action: 'add', title: 'فیلم تست v4' }, CTX);
  const wlList = await skills.runSkill('watchlist', { action: 'list' }, CTX);
  check('wired: watchlist add+list round-trips through the real store',
    wlAdd.ok === true && wlList.ok === true && wlList.items.some((i) => i.title === 'فیلم تست v4'),
    JSON.stringify(wlList).slice(0, 200));

  // 3g. time-timezones (pure date conversion)
  const tz = await skills.runSkill('time-timezones', { date: '2026-12-01T12:00:00Z' }, CTX);
  check('wired: time-timezones converts 2026-12-01 to Jalali (1405)',
    tz.ok === true && tz.gregorian === '2026-12-01' && /1405/.test(tz.jalali || ''), JSON.stringify(tz).slice(0, 200));

  // 3h. reminders-notes (real scheduler store)
  const rem = await skills.runSkill('reminders-notes', { text: 'یادآوری تست v4', minutes: 60 }, CTX);
  check('wired: reminders-notes creates a real reminder with an id',
    rem.ok === true && typeof rem.id === 'string', JSON.stringify(rem).slice(0, 200));

  // 3i. website-building (real HTML file on disk, verified — the build
  // worker's v6.3 shape: {out, files[], output} with HTTP-200 evidence,
  // no longer a bare `result` string)
  const site = await skills.runSkill('website-building', { title: 'سایت تست v4' }, CTX);
  check('wired: website-building returns real HTML containing the title',
    site.ok === true && typeof site.out === 'string' && fs.existsSync(site.out)
      && fs.readFileSync(site.out, 'utf8').includes('سایت تست v4')
      && Array.isArray(site.files) && site.files[0] && site.files[0].bytes > 0,
    `out=${site.out} ${JSON.stringify(site).slice(0, 200)}`);

  // 3j. game-coding (real game HTML)
  const game = await skills.runSkill('game-coding', { genre: 'runner', title: 'بازی تست v4' }, CTX);
  check('wired: game-coding returns real game HTML with a canvas',
    game.ok === true && game.result.includes('<canvas'), `len=${game.length}`);

  // 3k. data-analysis-charts (real chartstool.py stats)
  const csvFile = path.join(TMP, `mini-hermes-v4-skills-data-${stamp}.csv`);
  fs.writeFileSync(csvFile, 'name,score\nAli,10\nSara,20\nReza,30\n');
  const chart = await skills.runSkill('data-analysis-charts', { op: 'stats', file: csvFile, col: 'score' }, CTX);
  check('wired: data-analysis-charts computes real stats (3 rows, mean 20)',
    chart.ok === true && chart.rows === 3 && Math.abs(chart.mean - 20) < 0.01, JSON.stringify(chart).slice(0, 200));

  // 3l. film-download-and-stream (mock sidecar control plane)
  const st = await skills.runSkill('film-download-and-stream', { chatId: -100, file: '/tmp/fake-v4.mp4', title: 'فیلم تست' }, CTX);
  check('wired: film-download-and-stream starts playback via the real control plane (mock)',
    st.ok === true && st.state === 'playing', JSON.stringify(st).slice(0, 200));

  // 3m. link-health-check (mock browser page read)
  const link = await skills.runSkill('link-health-check', { url: 'https://example.com' }, CTX);
  check('wired: link-health-check reads a page through the real browser module (mock)',
    link.ok === true && typeof link.title === 'string', JSON.stringify(link).slice(0, 200));

  // 3n. film-poster (stub fetch -> real image file on disk)
  const posterOut = path.join(CTX.outDir, 'v4-poster.jpg');
  const poster = await skills.runSkill('film-poster', { prompt: 'پوستر تست', outFile: posterOut }, CTX);
  check('wired: film-poster writes a real image file to disk',
    poster.ok === true && fs.existsSync(posterOut) && fs.statSync(posterOut).size >= 1000, JSON.stringify(poster).slice(0, 200));

  // 3o. morning-briefing composite (weather + news, both stubbed)
  const brief = await skills.runSkill('morning-briefing', { city: 'تهران', topic: 'ایران' }, CTX);
  check('wired: morning-briefing composes real weather + real news',
    brief.ok === true && brief.briefing.includes('تهران') && brief.briefing.includes('تیتر خبر تست'), (brief.briefing || '').slice(0, 200));

  // 3p. study-buddy-arshad (stub fetch -> OpenAlex shape)
  const paper = await skills.runSkill('study-buddy-arshad', { query: 'مدیریت اسلامی' }, CTX);
  check('wired: study-buddy-arshad returns a real paper record',
    paper.ok === true && paper.papers && paper.papers[0].title === 'مقاله‌ی تست', JSON.stringify(paper).slice(0, 200));

  // 3q. domain-availability-check (whois CLI when present, honest refusal when not)
  const dom = await skills.runSkill('domain-availability-check', { domain: 'example.com' }, CTX);
  check('wired: domain-availability-check answers from real whois (or honestly refuses without it)',
    (dom.ok === true && typeof dom.available === 'boolean') || (dom.ok === false && /whois/.test(dom.error || '')),
    JSON.stringify(dom).slice(0, 200));

  // 3r. product-search-lists (stub fetch -> DDG shapes)
  const prod = await skills.runSkill('product-search-lists', { query: 'گوشی تست' }, CTX);
  check('wired: product-search-lists returns real web results',
    prod.ok === true && Array.isArray(prod.results) && prod.results.length > 0 && typeof prod.results[0].title === 'string',
    JSON.stringify(prod).slice(0, 200));

  // 3s. product-checking-reviews (stub fetch -> DDG shapes)
  // v6.3: productReviews now returns its hits in `sources` (with a
  // numbered `summary`), not `results` — accept either shape, and
  // require a real source (title + url) as the evidence.
  const rev = await skills.runSkill('product-checking-reviews', { query: 'گوشی تست' }, CTX);
  const revHits = Array.isArray(rev.results) ? rev.results : rev.sources;
  check('wired: product-checking-reviews returns real review search results',
    rev.ok === true && Array.isArray(revHits) && revHits.length > 0
      && typeof revHits[0].title === 'string' && typeof revHits[0].url === 'string'
      && typeof rev.summary === 'string' && rev.summary.length > 0,
    JSON.stringify(rev).slice(0, 200));

  // 3t. shopping-site-extraction (mock browser page read)
  const shop = await skills.runSkill('shopping-site-extraction', { url: 'https://example.com/shop' }, CTX);
  check('wired: shopping-site-extraction reads a shop page through the real browser module (mock)',
    shop.ok === true && typeof shop.title === 'string', JSON.stringify(shop).slice(0, 200));

  // 3u. server-status (real node os facts, no network)
  const st2 = await skills.runSkill('server-status', {}, CTX);
  check('wired: server-status returns real uptime/memory/disk numbers',
    st2.ok === true && typeof st2.uptimeSec === 'number' && st2.memTotalMB > 0 && st2.disk && st2.disk.totalGB > 0,
    JSON.stringify(st2).slice(0, 200));

  // 3v. server-file-management (real fs listing of the test out dir)
  const fm = await skills.runSkill('server-file-management', { path: CTX.outDir }, CTX);
  check('wired: server-file-management lists real directory entries',
    fm.ok === true && fm.kind === 'files' && Array.isArray(fm.entries),
    JSON.stringify(fm).slice(0, 200));

  // 3w. film-apps-sites-bots (real site HTML file + real bot tarball on
  // disk — same new build shape; bot kind is 'bot', deliverable app.tar.gz)
  const fsite = await skills.runSkill('film-apps-sites-bots', { title: 'اپ فیلم تست' }, CTX);
  const fbot = await skills.runSkill('film-apps-sites-bots', { title: 'ربات فیلم تست', kind: 'bot' }, CTX);
  check('wired: film-apps-sites-bots builds a real film site and a real film bot scaffold',
    fsite.ok === true && typeof fsite.out === 'string' && fs.existsSync(fsite.out)
      && fs.readFileSync(fsite.out, 'utf8').includes('اپ فیلم تست')
      && fbot.ok === true && fbot.kind === 'bot' && typeof fbot.out === 'string' && fs.existsSync(fbot.out),
    `site out=${fsite.out} bot out=${fbot.out}`);

  // --- cleanup + verdict ---------------------------------------------------
  try { fs.rmSync(CTX.outDir, { recursive: true, force: true }); } catch { /* ignore */ }
  for (const f of [process.env.WATCHLIST_FILE, process.env.SCHEDULES_FILE, csvFile]) {
    try { fs.unlinkSync(f); } catch { /* ignore */ }
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
})().catch((err) => {
  console.error('test crashed:', err);
  process.exit(1);
});
