// test/v6.3-deepening.js — v6.3 thin-skill deepening tests (standalone).
// Run: node test/v6.3-deepening.js   (exit 0 = all pass; SKIP = honest skip)
// Covers the v6.3 items (media-editing / sticker / animated-titles are
// NOT here — they belong to the dedicated media worker):
//  (a) film-poster: real TMDB poster bytes (stubbed fetch) + honest
//      no-poster failure; never a generated stand-in.
//  (b) weather forecast: getWeatherForecast 7-day daily + the
//      weather-analysis-forecast skill returning current + forecast.
//  (c) currency: finance-currency resolves دلار/usd/dollar/Eur/یورو/$
//      through currency.js (not the dollar-only live.js route).
//  (d) news: the 5 news skills send 5 different queries.
//  (e) film-taste-memory: recommendations ranked by stored taste.
//  (f) time-timezones: world clock via Intl (no API).
//  (g) server-file-management: upload/list/delete with confirm +
//      allowlist refusal for '..' escapes.
//  (h) memory: 2 MB cap + rolling summarisation (dropped facts land
//      in summaries['__rolled__'], file stays within the cap).
//  (i) /clean: backup.cleanCache frees log + temp + __pycache__ bytes
//      and never touches other files.
//  (j) Pollinations text lane: aiText falls back to it after Gemini
//      exhausts; honest all-lanes-down message when it also fails.
//  (k) Demucs pin: 2.6.0+cpu everywhere, no 2.5.1 in install paths.
//  (l) Skill labels: front-matter status matches the verified-130
//      record exactly (130 verified-draft, 9 not-verified kept).
//  (m) LIVE smoke: real Pollinations pong probe — SKIP when the VM
//      network blocks it (not a failure).
//  (n) Core bar (user 2026-12-01): no announce-only handlers — every
//      touched handler executes a real tool and delivers a verified
//      result, or refuses plainly; the /skill + tapped-skill dispatch
//      in server.js SENDS produced files instead of announcing JSON.
//  (o) Umbrella order (user 2026-12-02 00:12): live status + real
//      buttons — skill runs show a Thinking pill with a Stop button
//      and edit in place; delete approval is a real تایید/لغو card;
//      «حذف <file>» parses from chat text.
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-hermes-v63-'));
const MEM_FILE = path.join(TMP, 'memory.local.json');
const FILES_ROOT = path.join(TMP, 'server-files');
fs.mkdirSync(FILES_ROOT, { recursive: true });

// Env BEFORE requiring the modules (they read these at load time).
process.env.MEMORY_FILE_PATH = MEM_FILE;
process.env.SERVER_FILES_DIR = FILES_ROOT;
process.env.GEMINI_API_KEY = 'test-key-v63';

const live = require('../live');
const dates = require('../dates');
const aiMod = require('../ai');
const memstore = require('../memstore');
const backup = require('../backup');
const skills = require('../skills');

let pass = 0;
let fail = 0;
let skipped = 0;

function check(name, ok, detail) {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}
function skip(name, why) { skipped++; console.log(`SKIP ${name} — ${why}`); }

// --- Stub fetch -----------------------------------------------------------
function stubResponse(body, opts = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const buf = opts.buffer || null;
  return {
    ok: opts.status === undefined || (opts.status >= 200 && opts.status < 300),
    status: opts.status || 200,
    text: async () => text,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    arrayBuffer: async () => {
      const b = buf || Buffer.from(text);
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    },
  };
}

const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 0x41)]);

function tmdbStub(url) {
  const u = String(url);
  if (u.includes('/trending/movie/week')) {
    return stubResponse({ results: [
      { id: 1, title: 'Action Film', release_date: '2026-01-01', vote_average: 8, vote_count: 1000, genre_ids: [28], poster_path: '/a.jpg' },
      { id: 2, title: 'Comedy Film', release_date: '2026-02-01', vote_average: 7, vote_count: 900, genre_ids: [35], poster_path: '/b.jpg' },
    ] });
  }
  if (u.includes('/search/movie')) {
    if (u.includes('NoPoster')) {
      return stubResponse({ results: [{ id: 999, title: 'NoPoster Film', release_date: '2020-01-01', vote_average: 5, vote_count: 100, poster_path: null }] });
    }
    return stubResponse({ results: [{ id: 27205, title: 'Inception', original_title: 'Inception', release_date: '2010-07-15', vote_average: 8.4, vote_count: 30000, overview: 'A thief.', poster_path: '/9gk7adHYeDvHkCSEqAvQNLV5Uge.jpg', original_language: 'en' }] });
  }
  if (u.includes('/movie/27205/credits')) {
    return stubResponse({ cast: [], crew: [{ job: 'Director', name: 'Christopher Nolan' }] });
  }
  if (u.includes('/movie/27205')) {
    return stubResponse({ id: 27205, title: 'Inception', release_date: '2010-07-15', vote_average: 8.4, vote_count: 30000, genres: [{ name: 'اکشن' }, { name: 'علمی تخیلی' }], overview: 'A thief.', poster_path: '/9gk7adHYeDvHkCSEqAvQNLV5Uge.jpg' });
  }
  if (u.includes('/movie/999/credits')) return stubResponse({ cast: [], crew: [] });
  if (u.includes('/movie/999')) {
    return stubResponse({ id: 999, title: 'NoPoster Film', release_date: '2020-01-01', vote_average: 5, vote_count: 100, genres: [], overview: '', poster_path: null });
  }
  return stubResponse({}, { status: 404 });
}

function weatherStub(url) {
  const u = String(url);
  if (u.includes('geocoding-api.open-meteo.com')) {
    return stubResponse({ results: [{ latitude: 35.7, longitude: 51.4, name: 'Tehran', country: 'Iran' }] });
  }
  if (u.includes('api.open-meteo.com/v1/forecast') && u.includes('daily=')) {
    return stubResponse({ daily: {
      time: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'],
      temperature_2m_max: [12, 13, 11, 10, 12, 14, 13],
      temperature_2m_min: [3, 4, 2, 1, 3, 5, 4],
      precipitation_probability_max: [10, 20, 80, 60, 0, 0, 5],
      weather_code: [1, 2, 61, 63, 0, 0, 1],
    } });
  }
  if (u.includes('api.open-meteo.com/v1/forecast')) {
    return stubResponse({ current: { temperature_2m: 11, relative_humidity_2m: 40, weather_code: 1, wind_speed_10m: 8, time: '2026-12-01T12:00' } });
  }
  return stubResponse({}, { status: 404 });
}

function currencyStub(url) {
  const u = String(url);
  if (u.includes('open.er-api.com')) {
    return stubResponse({ result: 'success', rates: { EUR: 0.92, USD: 1, GBP: 0.79 }, time_last_update_utc: '2026-12-01T00:00:00Z' });
  }
  if (u.includes('tgju.org')) {
    return stubResponse({ data: [['2900000', '2880000', '2960000', '2950000', '10000', '0.3%', '2026-12-01', '1405-09-10']] });
  }
  return stubResponse({}, { status: 404 });
}

function newsStubFactory(seen) {
  return (url) => {
    const u = String(url);
    seen.push(u);
    const html = '<a class="result__a" href="https://example.com/news1">خبر فوتبال</a>'
      + '<a class="result__snippet" href="#">خلاصه‌ی خبر فوتبال</a>';
    return stubResponse(html);
  };
}

async function main() {
  const ctx = { fetchImpl: null, userId: 123, chatId: 1, outDir: path.join(TMP, 'out') };
  fs.mkdirSync(ctx.outDir, { recursive: true });

  // (a) film-poster ---------------------------------------------------------
  const posterFetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('image.tmdb.org')) return stubResponse('', { buffer: JPEG_BYTES });
    return tmdbStub(u);
  };
  const poster = await skills.runSkill('film-poster', { title: 'Inception' }, { ...ctx, fetchImpl: posterFetch });
  check('film-poster: real TMDB poster bytes downloaded + verified on disk',
    poster.ok && poster.posterUrl === 'https://image.tmdb.org/t/p/w500/9gk7adHYeDvHkCSEqAvQNLV5Uge.jpg'
      && poster.title === 'Inception' && poster.source === 'TMDB'
      && fs.existsSync(poster.out) && fs.statSync(poster.out).size > 1000,
    JSON.stringify(poster).slice(0, 300));
  const noPoster = await skills.runSkill('film-poster', { title: 'NoPoster' }, { ...ctx, fetchImpl: posterFetch });
  check('film-poster: no poster_path -> honest failure, no generated stand-in',
    !noPoster.ok && /پوستر رسمی ندارد/.test(noPoster.error || ''),
    JSON.stringify(noPoster).slice(0, 200));

  // (b) weather forecast ----------------------------------------------------
  const fc = await live.getWeatherForecast('تهران', weatherStub);
  check('weather forecast: 7 daily days with max/min + Persian description',
    fc.ok && fc.days.length === 7 && fc.days[0].max === 12 && fc.days[0].min === 3
      && fc.days[2].description === 'باران خفیف' && fc.city === 'Tehran',
    JSON.stringify(fc).slice(0, 300));
  const wSkill = await skills.runSkill('weather-analysis-forecast', { city: 'تهران' }, { ...ctx, fetchImpl: weatherStub });
  check('weather-analysis-forecast skill: current + 7-day forecast together',
    wSkill.ok && wSkill.current && wSkill.current.temperature === 11
      && Array.isArray(wSkill.forecast) && wSkill.forecast.length === 7,
    JSON.stringify(wSkill).slice(0, 300));

  // (c) currency ------------------------------------------------------------
  const curCtx = { ...ctx, fetchImpl: currencyStub };
  const eur = await skills.runSkill('finance-currency', { query: 'یورو' }, curCtx);
  check('finance-currency: «یورو» resolves to EUR via currency.js',
    eur.ok && eur.code === 'EUR' && eur.computed === true
      && Math.abs(eur.rateVsIRR - 2950000 / 0.92) < 1,
    JSON.stringify(eur).slice(0, 300));
  const usdWord = await skills.runSkill('finance-currency', { query: 'usd' }, curCtx);
  check('finance-currency: «usd» (lowercase) resolves to USD, direct TGJU price',
    usdWord.ok && usdWord.code === 'USD' && usdWord.computed === false && usdWord.rateVsIRR === 2950000,
    JSON.stringify(usdWord).slice(0, 200));
  const dollarSign = await skills.runSkill('finance-currency', { query: '$' }, curCtx);
  check('finance-currency: «$» resolves to USD',
    dollarSign.ok && dollarSign.code === 'USD', JSON.stringify(dollarSign).slice(0, 200));
  const dollarFa = await skills.runSkill('finance-currency', { query: 'دلار' }, curCtx);
  check('finance-currency: «دلار» resolves to USD (not the dollar-only route)',
    dollarFa.ok && dollarFa.code === 'USD', JSON.stringify(dollarFa).slice(0, 200));
  const eurCode = await skills.runSkill('finance-currency', { query: 'Eur' }, curCtx);
  check('finance-currency: «Eur» (mixed case) resolves to EUR',
    eurCode.ok && eurCode.code === 'EUR', JSON.stringify(eurCode).slice(0, 200));
  const noQuery = await skills.runSkill('finance-currency', {}, curCtx);
  check('finance-currency: no currency given -> TGJU dollar price (backward compatible)',
    noQuery.ok && noQuery.priceToman === 295000, JSON.stringify(noQuery).slice(0, 200));

  // (d) news: five skills, five queries --------------------------------------
  const newsSkills = ['news-all-fields', 'news-gathering-sources', 'news-updates-sources', 'news-understanding-topics', 'visual-video-news'];
  const queries = {};
  for (const name of newsSkills) {
    const seen = [];
    const r = await skills.runSkill(name, { topic: 'فوتبال' }, { ...ctx, fetchImpl: newsStubFactory(seen) });
    queries[name] = r.query || '';
    check(`news ${name}: returns results with its own query`,
      r.ok && (r.results || []).length >= 1 && typeof r.query === 'string' && r.query.length > 0,
      JSON.stringify(r).slice(0, 200));
  }
  const distinct = new Set(Object.values(queries));
  check('news: the 5 skills send 5 different queries (not one identical call)',
    distinct.size === 5, JSON.stringify(queries));

  // (e) film-taste-memory -----------------------------------------------------
  memstore.addTaste(123, { title: 'Inception', liked: true, note: 'ذهن‌سوز' });
  const rec = await skills.runSkill('film-recommendations', {}, { ...ctx, fetchImpl: tmdbStub });
  check('film-recommendations: stored taste ranks the matching genre first',
    rec.ok && rec.tasteUsed === true && rec.results[0].title === 'Action Film'
      && (rec.results[0].matchedGenres || []).includes('اکشن')
      && (rec.likedGenres || []).some((g) => g.replace(/[\u200C\u200D\s]/g, '') === 'اکشن'),
    JSON.stringify(rec).slice(0, 400));
  const recNoTaste = await skills.runSkill('film-recommendations', {}, { ...ctx, userId: 999, fetchImpl: tmdbStub });
  check('film-recommendations: no stored taste -> raw trending, tasteUsed false',
    recNoTaste.ok && recNoTaste.tasteUsed === false && recNoTaste.results.length === 2,
    JSON.stringify(recNoTaste).slice(0, 200));

  // (f) time-timezones ---------------------------------------------------------
  const clock = dates.worldClock(['Asia/Tehran', 'Europe/London'], new Date('2026-12-01T12:00:00Z'));
  const tehran = clock.times.find((t) => t.zone === 'Asia/Tehran');
  const london = clock.times.find((t) => t.zone === 'Europe/London');
  check('time-timezones: world clock via Intl (Tehran 15:30, London 12:00)',
    clock.ok && tehran && tehran.time === '15:30' && london && london.time === '12:00',
    JSON.stringify(clock).slice(0, 300));
  const badClock = dates.worldClock(['Not/AZone', 'Also/Bad']);
  check('time-timezones: unknown zones fail honestly, naming them',
    !badClock.ok && /Not\/AZone/.test(badClock.error || ''), JSON.stringify(badClock).slice(0, 200));
  const tzSkill = await skills.runSkill('time-timezones', { zones: ['Asia/Tehran', 'Asia/Tokyo'] }, ctx);
  check('time-timezones skill: world clock + Jalali date together',
    tzSkill.ok && Array.isArray(tzSkill.worldClock) && tzSkill.worldClock.length === 2
      && tzSkill.jalali === '10 آذر 1405',
    JSON.stringify(tzSkill).slice(0, 300));

  // (g) server-file-management -------------------------------------------------
  const srcFile = path.join(TMP, 'src.txt');
  fs.writeFileSync(srcFile, 'hello server files');
  const up = await skills.runSkill('server-file-management', { action: 'upload', file: srcFile, dest: 'up.txt' }, ctx);
  check('server-file-management: upload copies into the allowlisted dir',
    up.ok && up.path === path.join(FILES_ROOT, 'up.txt') && fs.readFileSync(up.path, 'utf8') === 'hello server files',
    JSON.stringify(up).slice(0, 200));
  // Approval gate (user 2026-12-02 00:20): overwriting an existing file
  // proposes first — no copy happens, the original stays byte-identical;
  // the re-run args carry the exact action so تایید executes the same
  // upload, not a bare re-run.
  const srcFile2 = path.join(TMP, 'src2.txt');
  fs.writeFileSync(srcFile2, 'NEW CONTENT overwrites');
  const upOverwrite = await skills.runSkill('server-file-management', { action: 'upload', file: srcFile2, dest: 'up.txt' }, ctx);
  check('approval gate: upload over an existing file asks for confirmation, original untouched',
    !upOverwrite.ok && upOverwrite.needsConfirm === true && upOverwrite.confirmKind === 'skill-confirm'
      && upOverwrite.confirmArgs && upOverwrite.confirmArgs.action === 'upload'
      && upOverwrite.confirmArgs.file === srcFile2 && upOverwrite.confirmArgs.dest === 'up.txt'
      && /رونویسی/.test(upOverwrite.confirmDetail || '')
      && fs.readFileSync(path.join(FILES_ROOT, 'up.txt'), 'utf8') === 'hello server files',
    JSON.stringify(upOverwrite).slice(0, 300));
  const upOverwriteYes = await skills.runSkill('server-file-management', { action: 'upload', file: srcFile2, dest: 'up.txt', confirmed: true }, ctx);
  check('approval gate: confirmed overwrite replaces the file (one approval, no second round)',
    upOverwriteYes.ok && fs.readFileSync(path.join(FILES_ROOT, 'up.txt'), 'utf8') === 'NEW CONTENT overwrites',
    JSON.stringify(upOverwriteYes).slice(0, 200));
  const listed = await skills.runSkill('server-file-management', { action: 'list' }, ctx);
  check('server-file-management: list shows the uploaded file',
    listed.ok && (listed.entries || []).some((e) => e.name === 'up.txt'),
    JSON.stringify(listed).slice(0, 200));
  const delNoConfirm = await skills.runSkill('server-file-management', { action: 'delete', target: 'up.txt' }, ctx);
  check('server-file-management: delete without confirm asks for confirmation, file stays',
    !delNoConfirm.ok && delNoConfirm.needsConfirm === true && fs.existsSync(path.join(FILES_ROOT, 'up.txt')),
    JSON.stringify(delNoConfirm).slice(0, 200));
  const del = await skills.runSkill('server-file-management', { action: 'delete', target: 'up.txt', confirm: true }, ctx);
  check('server-file-management: delete with confirm removes the file',
    del.ok && !fs.existsSync(path.join(FILES_ROOT, 'up.txt')), JSON.stringify(del).slice(0, 200));
  const escape = await skills.runSkill('server-file-management', { action: 'delete', target: '../escape.txt', confirm: true }, ctx);
  check('server-file-management: ".." escape is refused',
    !escape.ok, JSON.stringify(escape).slice(0, 200));
  const upEscape = await skills.runSkill('server-file-management', { action: 'upload', file: srcFile, dest: '../escape.txt' }, ctx);
  check('server-file-management: upload outside the allowlist is refused',
    !upEscape.ok && !fs.existsSync(path.join(TMP, 'escape.txt')), JSON.stringify(upEscape).slice(0, 200));

  // (h) memory: 2 MB cap + rolling summarisation ----------------------------
  check('memory: default cap is 2 MB (not 256 KB)',
    memstore.CAP_BYTES === 2 * 1024 * 1024, `CAP_BYTES=${memstore.CAP_BYTES}`);
  const memOut = execFileSync('node', ['-e', `
    const fs = require('node:fs');
    const m = require(${JSON.stringify(path.join(ROOT, 'memstore.js'))});
    for (let i = 0; i < 30; i++) m.setFact(7, 'k' + i, 'v'.repeat(200));
    const j = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(TMP, 'mem-small.json'))}, 'utf8'));
    const size = fs.statSync(${JSON.stringify(path.join(TMP, 'mem-small.json'))}).size;
    console.log(JSON.stringify({ size, cap: m.CAP_BYTES, rolled: (j.summaries && j.summaries[m.ROLLED_KEY] || []).length, factsLeft: Object.keys(j.facts['7'] || {}).length }));
  `], {
    env: { ...process.env, MEMORY_FILE_PATH: path.join(TMP, 'mem-small.json'), MEMORY_CAP_BYTES: '3000' },
    encoding: 'utf8',
  });
  const memRes = JSON.parse(memOut.trim().split('\n').pop());
  check('memory: small-cap trim keeps the file within the cap AND rolls dropped facts into summaries',
    memRes.size <= 3000 && memRes.rolled > 0,
    JSON.stringify(memRes));
  const serverSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  check('memory: server.js cap is 2 MB with a rollup (no 256 KB cap left)',
    serverSrc.includes('2 * 1024 * 1024') && !serverSrc.includes('256 * 1024') && serverSrc.includes('__rolled__'),
    '');

  // (i) /clean -----------------------------------------------------------------
  const fakeRepo = path.join(TMP, 'repo');
  const fakeTmp = path.join(TMP, 'tmpdir');
  fs.mkdirSync(path.join(fakeRepo, 'sub', '__pycache__'), { recursive: true });
  fs.mkdirSync(fakeTmp, { recursive: true });
  fs.writeFileSync(path.join(fakeRepo, 'mini-hermes.log'), 'x'.repeat(100));
  fs.writeFileSync(path.join(fakeRepo, 'sub', '__pycache__', 'mod.pyc'), 'y'.repeat(50));
  fs.writeFileSync(path.join(fakeTmp, 'mini-hermes-test-1.tmp'), 'z'.repeat(70));
  fs.writeFileSync(path.join(fakeTmp, 'keep-me.txt'), 'keep');
  const cleaned = await backup.cleanCache({ repoDir: fakeRepo, tmpDir: fakeTmp, logFile: path.join(fakeRepo, 'mini-hermes.log') });
  check('/clean: frees log + temp + __pycache__ bytes and reports them',
    cleaned.ok && cleaned.freedBytes === 220 && cleaned.files === 3,
    JSON.stringify(cleaned).slice(0, 300));
  check('/clean: log truncated, temp file gone, pycache gone, other files untouched',
    fs.statSync(path.join(fakeRepo, 'mini-hermes.log')).size === 0
      && !fs.existsSync(path.join(fakeTmp, 'mini-hermes-test-1.tmp'))
      && !fs.existsSync(path.join(fakeRepo, 'sub', '__pycache__'))
      && fs.readFileSync(path.join(fakeTmp, 'keep-me.txt'), 'utf8') === 'keep',
    '');

  // (j) Pollinations text lane ---------------------------------------------------
  const geminiFail = async (url) => {
    const u = String(url);
    if (u.includes('text.pollinations.ai')) {
      return { ok: true, status: 200, text: async () => 'سلام! جواب Pollinations.', json: async () => ({}) };
    }
    return { ok: false, status: 503, text: async () => '{}', json: async () => ({}) };
  };
  const aiFallback = await aiMod.aiText([{ role: 'user', content: 'سلام' }], { fetchImpl: geminiFail, timeoutMs: 5000 });
  check('Pollinations lane: aiText falls back to it after all Gemini lanes exhaust',
    aiFallback.ok && aiFallback.model === 'pollinations-text' && aiFallback.fallback === true
      && /Pollinations/.test(aiFallback.text),
    JSON.stringify(aiFallback).slice(0, 300));
  const allDownFetch = async () => ({ ok: false, status: 503, text: async () => '{}', json: async () => ({}) });
  const aiDown = await aiMod.aiText([{ role: 'user', content: 'سلام' }], { fetchImpl: allDownFetch, timeoutMs: 5000 });
  check('Pollinations lane: honest all-lanes-down message when it also fails',
    !aiDown.ok && /همه‌ی مسیرها خاموش‌اند/.test(aiDown.error || ''),
    JSON.stringify(aiDown).slice(0, 300));
  const probe = await aiMod.probePollinationsText(geminiFail);
  check('Pollinations lane: probe entry reports lane + ok',
    probe.lane === 'pollinations-text' && probe.ok === true && typeof probe.ms === 'number',
    JSON.stringify(probe).slice(0, 200));

  // (k) Demucs pin ---------------------------------------------------------------
  const setupSh = fs.readFileSync(path.join(ROOT, '.devcontainer', 'setup-media-tools.sh'), 'utf8');
  check('Demucs pin: setup script pins torch/torchaudio 2.6.0+cpu, no 2.5.1',
    setupSh.includes('torch==2.6.0+cpu torchaudio==2.6.0+cpu') && !setupSh.includes('2.5.1'),
    '');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  check('Demucs pin: README names the 2.6.0+cpu pin',
    readme.includes('torch==2.6.0+cpu') && readme.includes('torchaudio==2.6.0+cpu'), '');
  const userbotSh = fs.readFileSync(path.join(ROOT, 'scripts', 'install-userbot.sh'), 'utf8');
  const vendorReadme = fs.readFileSync(path.join(ROOT, 'vendor', 'README.md'), 'utf8');
  check('Demucs pin: no 2.5.1 pin left in install-userbot.sh or vendor/README.md',
    !userbotSh.includes('2.5.1') && !vendorReadme.includes('2.5.1'), '');

  // (l) Skill labels ---------------------------------------------------------------
  const progress = JSON.parse(fs.readFileSync('/home/hatch/workspace/goals/hermes-agent-for-phone/hidden_files/hermes-skills-progress.json', 'utf8'));
  const verified = new Set(progress.verified.map((v) => v.name));
  // Rewritten-as-new mini implementations: the verified-130 record still
  // lists the OLD draft, but the file was replaced wholesale by a new
  // implementation whose honest status is `wired` (same as jellykit-tools).
  // github: rewritten 2026-12-02 00:19 for v6 GITHUB-MASTERY (user order
  // 00:19) — executor github.js, full REST client; the batch-H draft the
  // record verified (git/gh CLI only) no longer exists. The record entry
  // is stale; the file label is correct. Do NOT relabel to verified-draft
  // (that would claim the old verification for the new implementation).
  const REWRITTEN_MINI = new Set(['github']);
  let labelBad = [];
  let labelTotal = 0;
  for (const f of fs.readdirSync(path.join(ROOT, 'skills'))) {
    if (!f.endsWith('.md') || f === 'README.md') continue;
    labelTotal++;
    const name = f.slice(0, -3);
    const txt = fs.readFileSync(path.join(ROOT, 'skills', f), 'utf8');
    const m = txt.match(/^status: (.+)$/m);
    const st = m ? m[1].trim() : '';
    if (verified.has(name) && !REWRITTEN_MINI.has(name) && st !== 'verified-draft') labelBad.push(`${name}=${st}`);
    if (!verified.has(name) && name !== 'jellykit-tools' && st === 'verified-draft') labelBad.push(`${name}=${st} (not verified)`);
  }
  check('skill labels: every verified-130 skill is verified-draft, none of the 9 unverified is',
    // Invariant, not a snapshot: other workers keep adding skills, so the
    // total is reported, not hard-coded. (2026-12-01: 1 new contradiction
    // appeared from another worker — livetv claims verified-draft but is
    // not in the verified-130 record; flagged here, file left untouched
    // for its owning worker to resolve.)
    labelBad.length === 0 && labelTotal > 0,
    `total=${labelTotal} bad=[${labelBad.slice(0, 5).join('; ')}]`);
  check('skill labels: coverage wired and in sync with disk',
    (() => { const l = skills.listSkills(); const v = skills.verifyCoverageAgainstDisk(); return l.total === l.wired && v.inSync && l.total === labelTotal; })(),
    JSON.stringify(skills.listSkills()).slice(0, 120));

  // (n) Core bar (user 2026-12-01): no announce-only handlers --------------
  // Every touched handler must EXECUTE a real tool and DELIVER a real,
  // verified result — or refuse plainly naming what is missing.
  // Standing honesty rule (user 2026-12-02 00:08): never say something was
  // done when it was not done or not proven — the success message comes
  // only AFTER the verification step, and the verification evidence (what
  // ran, what was checked) is part of the reply.
  const posterBytes = fs.readFileSync(poster.out);
  check('no-announce: poster result carries disk-verified bytes equal to the file on disk',
    poster.ok && poster.verified && poster.verified.bytes === fs.statSync(poster.out).size
      && posterBytes[0] === 0xff && posterBytes[1] === 0xd8,
    JSON.stringify(poster.verified || {}));
  const unknownCur = await skills.runSkill('finance-currency', { query: 'بلبلبل' }, curCtx);
  check('no-announce: unknown currency refuses plainly (no invented rate)',
    !unknownCur.ok && /بلبلبل/.test(unknownCur.error || ''),
    JSON.stringify(unknownCur).slice(0, 200));
  const emptyPoster = await skills.runSkill('film-poster', { title: '' }, { ...ctx, fetchImpl: posterFetch });
  check('no-announce: empty poster title refuses instead of announcing',
    !emptyPoster.ok, JSON.stringify(emptyPoster).slice(0, 200));
  const deadFetch = async () => ({ ok: false, status: 503, text: async () => '', json: async () => ({}) });
  const deadNews = await skills.runSkill('news-all-fields', { topic: 'فوتبال' }, { ...ctx, fetchImpl: deadFetch });
  check('no-announce: dead news sources fail honestly (no fake headlines)',
    !deadNews.ok, JSON.stringify(deadNews).slice(0, 200));
  const serverSrc2 = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  check('no-announce: /skill dispatch SENDS a produced file (sendTelegramFile), not JSON text',
    serverSrc2.includes("sendTelegramFile(method, chatId, r.out, path.basename(r.out), caption)"),
    '');
  check('no-announce: tapped-skill dispatch (runSkillWithStatus) also SENDS a produced file',
    serverSrc2.includes("sendTelegramFile(method, chatId, fileOut.out, path.basename(fileOut.out), caption)"),
    '');
  check('no-announce: /clean reports the exact measured freed bytes (220 = 100 log + 70 tmp + 50 pycache)',
    cleaned.freedBytes === 220, `freedBytes=${cleaned.freedBytes}`);
  check('honesty: both file-delivery captions carry verified byte evidence',
    (serverSrc2.match(/بایت تاییدشده روی دیسک/g) || []).length === 2,
    '');
  check('honesty: /clean evidence lists every deleted file with its bytes, summing to freedBytes',
    cleaned.ok && Array.isArray(cleaned.removed) && cleaned.removed.length === 3
      && cleaned.removed.reduce((s, f) => s + (f.bytes || 0), 0) === cleaned.freedBytes,
    JSON.stringify(cleaned.removed || []));
  check('honesty: no touched handler claims a bare "انجام شد" — results carry data, not claims',
    !JSON.stringify([poster, unknownCur, deadNews, cleaned]).includes('انجام شد'),
    '');

  // (o) Umbrella order (user 2026-12-02 00:12): live status + real buttons
  const serverSrc3 = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const skillsSrc = fs.readFileSync(path.join(ROOT, 'skills.js'), 'utf8');
  check('umbrella: runSkillLive sends a Thinking pill with a real Stop button, ticks elapsed time, drops results after a stop',
    serverSrc3.includes('async function runSkillLive(')
      && serverSrc3.includes('reply_markup: stopKeyboard(id)')
      && serverSrc3.includes('setInterval(() => {')
      && serverSrc3.includes('if (task.cancelled) return { cancelled: true };'),
    '');
  // Approval gate 2026-12-02 00:20 added a THIRD call site: the confirm
  // branch re-runs the recorded skill with confirmed:true. The /cleanup
  // callback added a FOURTH (bug-sweep 2026-12-02: the count was 3 until
  // the cleanup wiring landed — every skill run must still go through
  // runSkillLive; if this count moves again, confirm the new site is
  // a real dispatch path before updating it).
  check('umbrella: all skill runs go through runSkillLive (2 dispatch paths + confirm re-run + /cleanup)',
    (serverSrc3.match(/await runSkillLive\(/g) || []).length === 4,
    '');
  check('umbrella: delete approval is a real تایید/لغو card (file-delete kind, path is the detail, yes-branch deletes for real)',
    serverSrc3.includes("if (p.kind === 'file-delete')")
      && (serverSrc3.match(/if \(r\.needsConfirm\) \{/g) || []).length === 3
      && serverSrc3.includes("r.confirmKind || (r.path ? 'file-delete' : 'skill-confirm')")
      && serverSrc3.includes("if (kind === 'file-delete')")
      && serverSrc3.includes('skillsMod.deleteServerFile(p.detail, true)'),
    '');
  check('umbrella: deleteServerFile is exported for the confirm handler',
    skillsSrc.includes('deleteServerFile, skillNames'),
    '');
  const textDel = await skills.runSkill('server-file-management', { query: 'delete no-such.txt' }, ctx);
  check('umbrella: «حذف <file>» in chat text parses to a delete needing confirm (not a list error)',
    textDel.needsConfirm === true && /no-such\.txt/.test(textDel.path || ''),
    JSON.stringify(textDel).slice(0, 200));

  // (m) LIVE smoke: real Pollinations pong -----------------------------------------
  try {
    const liveProbe = await aiMod.probePollinationsText();
    if (liveProbe.ok) check('LIVE Pollinations pong probe (real network)', true, liveProbe.detail);
    else skip('LIVE Pollinations pong probe (real network)', liveProbe.detail || 'no answer');
  } catch (e) {
    skip('LIVE Pollinations pong probe (real network)', e.message);
  }

  console.log(`\n${pass} passed, ${fail} failed, ${skipped} skipped (tmp: ${TMP})`);
  process.exitCode = fail ? 1 : 0;
}

main().catch((err) => {
  console.error('FATAL', err);
  process.exitCode = 1;
});
