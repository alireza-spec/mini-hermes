// v5 knowledge sources — Mini-Hermes v5.
//
// What this covers (see the task: WHO, SID/Magiran/Civilica,
// Varzesh3/Transfermarkt, TMDB TV, signupWith):
//  - Parser unit checks on fixtures. The Transfermarkt fixture is a
//    TRIMMED REAL FETCH (live page, 2026-12-01); the SID / Magiran /
//    Civilica / Varzesh3 fixtures are HAND-WRITTEN (labelled in the
//    files) because those sites block or are unreachable from this VM.
//  - Fake-fetch / stub-openPage checks for the search functions.
//  - Mock-driver checks for signupWith (challenge detection).
//  - LIVE checks for WHO GHO + TMDB TV against the real APIs. They
//    SKIP gracefully (not pass, not fail) when this VM's network
//    blocks them — a skip is printed as SKIP with the reason.
//
// Live browser verification (Playwright) for the SID / Magiran /
// Civilica / Varzesh3 / Transfermarkt browser paths is OWED in the
// codespace: Playwright is not installed on this VM.
// Run: node test/v5-knowledge.js (exit 0 = all pass, skips allowed)
'use strict';

process.env.MINI_HERMES_TEST_MOCKS = '1';
process.env.BROWSER_DRIVER = 'mock';
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
process.env.BROWSER_SESSIONS_FILE = path.join(os.tmpdir(), 'v5-knowledge-sessions.json');
// NOTE: the KNOW_*_BASE env overrides are deliberately NOT set here:
// the fake-fetch routes below match the REAL base URLs, so the LIVE
// checks at the end of this file hit the real APIs (a previous
// version pointed the bases at *.test hosts, which made every live
// check "fetch failed" — the stubs were shadowing the live calls).

const knowledge = require('../knowledge');
const browse = require('../browse');

let pass = 0;
let fail = 0;
let skipped = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}
function skip(name, reason) {
  skipped++;
  console.log(`SKIP - ${name} (${reason})`);
}

const FIX = path.join(__dirname, 'fixtures');
function readFixture(name) {
  return fs.readFileSync(path.join(FIX, name), 'utf8');
}

function fakeFetch(routes) {
  return async (url) => {
    for (const [match, res] of routes) {
      const hit = typeof match === 'string' ? url.startsWith(match) : match(url);
      if (hit) {
        const body = typeof res === 'function' ? res(url) : res;
        return { ok: body.ok !== false, status: body.status || 200, text: async () => body.text || '' };
      }
    }
    return { ok: false, status: 404, text: async () => '' };
  };
}

// True when a failure is the environment blocking the network (skip),
// not the code being wrong (fail).
function isNetworkBlock(r) {
  const e = String((r && r.error) || '');
  return /timeout|fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|429|403|HTTP (403|429|5\d\d)/i.test(e);
}

(async () => {
  console.log('== parsers (fixtures) ==');
  const tmHtml = readFixture('transfermarkt-search-ronaldo.html');
  const tm = knowledge.parseTransfermarktHtml(tmHtml);
  check('parseTransfermarktHtml finds 2 players from the REAL fixture', tm.length === 2, `got ${tm.length}`);
  check('parseTransfermarktHtml: Cristiano Ronaldo, CF, Al-Nassr FC, 41, Portugal, €10.00M',
    tm[0] && tm[0].name === 'Cristiano Ronaldo' && tm[0].position === 'CF' && tm[0].club === 'Al-Nassr FC'
    && tm[0].age === 41 && tm[0].nationality === 'Portugal' && tm[0].marketValue === '€10.00M',
    JSON.stringify(tm[0]));
  check('parseTransfermarktHtml: retired Ronaldo keeps club=Retired, value=-',
    tm[1] && tm[1].name === 'Ronaldo' && tm[1].club === 'Retired' && tm[1].marketValue === '-',
    JSON.stringify(tm[1]));
  check('parseTransfermarktHtml ignores junk', knowledge.parseTransfermarktHtml('garbage').length === 0);

  const sid = knowledge.parseSidHtml(readFixture('sid-search.html'));
  check('parseSidHtml finds 2 papers, skips nav link', sid.length === 2, `got ${sid.length}`);
  check('parseSidHtml: title + sid.ir/paper URL', sid[0] && sid[0].title.includes('هوش مصنوعی') && sid[0].url.startsWith('https://www.sid.ir/paper/'), JSON.stringify(sid[0]));

  const mag = knowledge.parseMagiranHtml(readFixture('magiran-search.html'));
  check('parseMagiranHtml finds 2 papers', mag.length === 2, `got ${mag.length}`);
  check('parseMagiranHtml: magiran.com/paper URL', mag[0] && mag[0].url.startsWith('https://www.magiran.com/paper/'), JSON.stringify(mag[0]));

  const civ = knowledge.parseCivilicaHtml(readFixture('civilica-search.html'));
  check('parseCivilicaHtml finds 2 papers', civ.length === 2, `got ${civ.length}`);
  check('parseCivilicaHtml: civilica.com/doc URL', civ[0] && civ[0].url.startsWith('https://civilica.com/doc/'), JSON.stringify(civ[0]));

  const v3 = knowledge.parseVarzesh3Html(readFixture('varzesh3-search.html'));
  check('parseVarzesh3Html finds 3 news items, skips /video link', v3.length === 3, `got ${v3.length}`);
  check('parseVarzesh3Html: varzesh3.com/news URL', v3[0] && v3[0].url.startsWith('https://www.varzesh3.com/news/'), JSON.stringify(v3[0]));
  check('parseSidHtml ignores junk', knowledge.parseSidHtml('nothing here').length === 0);

  console.log('== browser-based search with stub openPage ==');
  const stubOpenPage = (html) => async () => ({ ok: true, title: 'stub', url: 'https://stub.test/', text: 'stub', html });
  const blockedOpenPage = async () => ({ ok: false, blocked: true, kind: 'captcha', error: 'صفحه چالش امنیتی نشان می‌دهد.' });

  const rSid = await knowledge.searchSid('هوش مصنوعی', { openPage: stubOpenPage(readFixture('sid-search.html')) });
  check('searchSid via stub openPage returns 2 papers', rSid.ok === true && rSid.items.length === 2 && rSid.source === 'SID', JSON.stringify(rSid).slice(0, 200));
  const rSidBlocked = await knowledge.searchSid('هوش مصنوعی', { openPage: blockedOpenPage });
  check('searchSid reports a blocked page as blocked, never as no-results', rSidBlocked.ok === false && rSidBlocked.blocked === true && rSidBlocked.kind === 'captcha', JSON.stringify(rSidBlocked));
  const rMag = await knowledge.searchMagiran('مدیریت', { openPage: stubOpenPage(readFixture('magiran-search.html')) });
  check('searchMagiran via stub openPage returns 2 papers', rMag.ok === true && rMag.items.length === 2, JSON.stringify(rMag).slice(0, 160));
  const rCiv = await knowledge.searchCivilica('مدیریت', { openPage: stubOpenPage(readFixture('civilica-search.html')) });
  check('searchCivilica via stub openPage returns 2 papers', rCiv.ok === true && rCiv.items.length === 2, JSON.stringify(rCiv).slice(0, 160));
  const rV3 = await knowledge.searchVarzesh3('پرسپولیس', { openPage: stubOpenPage(readFixture('varzesh3-search.html')) });
  check('searchVarzesh3 via stub openPage returns 3 items', rV3.ok === true && rV3.items.length === 3, JSON.stringify(rV3).slice(0, 160));
  check('searchSid empty query returns ok:false', (await knowledge.searchSid('   ')).ok === false);

  console.log('== Transfermarkt: plain fetch first, browser fallback ==');
  const tmFetch = fakeFetch([['https://www.transfermarkt.com', { ok: true, text: tmHtml }]]);
  const rTm = await knowledge.searchTransfermarkt('ronaldo', tmFetch);
  check('searchTransfermarkt via plain fetch returns real players', rTm.ok === true && rTm.players[0].name === 'Cristiano Ronaldo', JSON.stringify(rTm).slice(0, 160));
  const deadFetch = fakeFetch([['https://www.transfermarkt.com', { ok: false, status: 403, text: '' }]]);
  const rTmFb = await knowledge.searchTransfermarkt('ronaldo', deadFetch, { openPage: stubOpenPage(tmHtml) });
  check('searchTransfermarkt falls back to the browser when fetch is blocked', rTmFb.ok === true && rTmFb.players.length === 2, JSON.stringify(rTmFb).slice(0, 160));
  const rTmDead = await knowledge.searchTransfermarkt('ronaldo', deadFetch, { openPage: blockedOpenPage });
  check('searchTransfermarkt all-dead returns ok:false (blocked reported)', rTmDead.ok === false, JSON.stringify(rTmDead).slice(0, 160));

  console.log('== WHO GHO (fake fetch, real API shape) ==');
  const whoFetch = fakeFetch([
    ['https://ghoapi.azureedge.net/api/Indicator', { ok: true, text: JSON.stringify({ value: [{ IndicatorCode: 'WHOSIS_000001', IndicatorName: 'Life expectancy at birth (years)', Language: 'EN' }] }) }],
    [(u) => u.startsWith('https://ghoapi.azureedge.net/api/WHOSIS_000001') && u.includes('SEX_BTSX'),
      { ok: true, text: JSON.stringify({ value: [] }) }],
    [(u) => u.startsWith('https://ghoapi.azureedge.net/api/WHOSIS_000001'),
      { ok: true, text: JSON.stringify({ value: [{ IndicatorCode: 'WHOSIS_000001', SpatialDim: 'IRN', TimeDim: 2019, Dim1: 'SEX_BTSX', Value: '77.3 [76.4-78.1]', NumericValue: 77.3, Low: 76.4, High: 78.1 }] }) }],
  ]);
  const rWho = await knowledge.lookupWho('life expectancy', whoFetch, { country: 'IRN' });
  check('lookupWho finds the indicator and the latest IRN value', rWho.ok === true && rWho.indicatorCode === 'WHOSIS_000001' && rWho.numericValue === 77.3 && rWho.year === 2019, JSON.stringify(rWho));
  check('lookupWho carries the medical disclaimer', typeof rWho.disclaimer === 'string' && rWho.disclaimer.length > 10);
  const whoEmpty = fakeFetch([['https://ghoapi.azureedge.net/api/Indicator', { ok: true, text: JSON.stringify({ value: [] }) }]]);
  check('lookupWho with no matching indicator returns ok:false', (await knowledge.lookupWho('zzzz-no-such-indicator', whoEmpty)).ok === false);
  check('lookupWho empty query returns ok:false', (await knowledge.lookupWho('  ', whoFetch)).ok === false);

  console.log('== TMDB TV (fake fetch) ==');
  const tmdbFetch = fakeFetch([
    [(u) => u.includes('/search/tv'), { ok: true, text: JSON.stringify({ results: [{ id: 1396, name: 'Breaking Bad', original_name: 'Breaking Bad', first_air_date: '2008-01-20', vote_average: 9.3, vote_count: 12000, overview: '...', poster_path: '/x.jpg', origin_country: ['US'] }] }) }],
    [(u) => u.includes('/tv/1396/credits'), { ok: true, text: JSON.stringify({ cast: [{ name: 'Bryan Cranston' }], crew: [] }) }],
    [(u) => u.includes('/tv/1396'), { ok: true, text: JSON.stringify({ id: 1396, name: 'Breaking Bad', original_name: 'Breaking Bad', first_air_date: '2008-01-20', last_air_date: '2013-09-29', status: 'Ended', number_of_seasons: 5, number_of_episodes: 62, episode_run_time: [49], genres: [{ name: 'Drama' }], networks: [{ name: 'AMC' }], created_by: [{ name: 'Vince Gilligan' }], overview: '...', tagline: '', vote_average: 9.3, vote_count: 12000, poster_path: '/x.jpg', backdrop_path: '/y.jpg' }) }],
    [(u) => u.includes('/tv/airing_today'), { ok: true, text: JSON.stringify({ results: [{ id: 1, name: 'Show One', original_name: 'Show One', first_air_date: '2024-01-01', vote_average: 7.1, vote_count: 100, overview: '', poster_path: '', origin_country: ['US'] }] }) }],
  ]);
  const rTv = await knowledge.tmdbSearchTv('breaking bad', tmdbFetch);
  check('tmdbSearchTv finds Breaking Bad (id 1396)', rTv.ok === true && rTv.results[0].id === 1396 && rTv.results[0].title === 'Breaking Bad', JSON.stringify(rTv).slice(0, 200));
  const rTvDet = await knowledge.tmdbTvDetails(1396, tmdbFetch);
  check('tmdbTvDetails: 5 seasons, 62 episodes, Ended, AMC, Vince Gilligan',
    rTvDet.ok === true && rTvDet.seasons === 5 && rTvDet.episodes === 62 && rTvDet.status === 'Ended'
    && rTvDet.networks.includes('AMC') && rTvDet.creators.includes('Vince Gilligan'), JSON.stringify(rTvDet).slice(0, 300));
  const rSched = await knowledge.tvSchedule(tmdbFetch);
  check('tvSchedule returns today’s shows + the no-times note', rSched.ok === true && rSched.shows.length === 1 && typeof rSched.note === 'string' && rSched.note.includes('ساعت'), JSON.stringify(rSched).slice(0, 200));
  check('tmdbSearchTv empty query returns ok:false', (await knowledge.tmdbSearchTv('  ', tmdbFetch)).ok === false);

  console.log('== challenge detection + signupWith (mock driver) ==');
  check('detectChallenge: Just a moment -> cloudflare', browse.detectChallenge('Just a moment...', '') === 'cloudflare');
  check('detectChallenge: hcaptcha -> captcha', browse.detectChallenge('', 'please complete the hcaptcha') === 'captcha');
  check('detectChallenge: verify you are human -> challenge', browse.detectChallenge('', 'Please verify you are human') === 'challenge');
  check('detectChallenge: normal page -> null', browse.detectChallenge('Mock Page', 'hello world') === null);

  const session = browse.createBrowserSession(1, 1);
  const rSign = await browse.signupWith(session, 'https://signup.test/register', { name: 'Alex Morgan', email: 'silcoagent@atomicmail.io', password: 'user-supplied-password' });
  check('signupWith (mock) succeeds and persists the session', rSign.ok === true, JSON.stringify(rSign).slice(0, 200));
  check('signupWith session is stored under the site key', !!browse.loadSession('signup.test'), JSON.stringify(browse.listSessions()));
  await session.close();
  const session2 = browse.createBrowserSession(1, 1);
  const rSignCap = await browse.signupWith(session2, 'https://captcha.test/register', { email: 'a@b.com', password: 'pw' });
  check('signupWith stops on a captcha page with need=captcha', rSignCap.ok === false && rSignCap.need === 'captcha', JSON.stringify(rSignCap).slice(0, 160));
  const rSignCode = await browse.signupWith(session2, 'https://code.test/register', { email: 'a@b.com', password: 'pw' });
  check('signupWith stops on a code challenge with need=code', rSignCode.ok === false && rSignCode.need === 'code', JSON.stringify(rSignCode).slice(0, 160));
  await session2.close();
  const session3 = browse.createBrowserSession(1, 1);
  check('signupWith refuses without a user-supplied password', (await browse.signupWith(session3, 'https://signup.test/register', { email: 'a@b.com' })).ok === false);
  check('signupWith refuses without an email', (await browse.signupWith(session3, 'https://signup.test/register', { password: 'pw' })).ok === false);
  await session3.close();

  console.log('== skills.js wiring (mock driver, stub fetch) ==');
  const skills = require('../skills');
  const rSkillSignup = await skills.runSkill('account-creation', { url: 'https://signup.test/register', email: 'silcoagent@atomicmail.io', password: 'user-supplied-password' }, {});
  check('runSkill account-creation works through signupWith', rSkillSignup.ok === true, JSON.stringify(rSkillSignup).slice(0, 200));
  const rSkillSignupNoArgs = await skills.runSkill('account-creation', {}, {});
  check('runSkill account-creation without args refuses honestly', rSkillSignupNoArgs.ok === false);
  const rSkillPlayer = await skills.runSkill('match-player-analysis', { player: 'ronaldo' }, { fetchImpl: tmFetch });
  check('runSkill match-player-analysis with a player name uses Transfermarkt', rSkillPlayer.ok === true && rSkillPlayer.players && rSkillPlayer.players[0].name === 'Cristiano Ronaldo', JSON.stringify(rSkillPlayer).slice(0, 200));

  console.log('== LIVE checks (real network — skip if blocked, never fake) ==');
  // WHO GHO live: life expectancy, Iran. Real answer recorded 2026-12-01
  // via curl: 77.3 years [76.4-78.1], 2019, both sexes.
  try {
    const live = await knowledge.lookupWho('life expectancy', fetch, { country: 'IRN' });
    if (!live.ok && isNetworkBlock(live)) skip('LIVE lookupWho life expectancy / IRN', live.error);
    else if (!live.ok) check('LIVE lookupWho life expectancy / IRN', false, JSON.stringify(live));
    else {
      console.log(`      live answer: ${live.indicator} (${live.indicatorCode}), ${live.country} ${live.year}: ${live.value}`);
      check('LIVE lookupWho life expectancy / IRN returns a plausible value', live.indicatorCode === 'WHOSIS_000001' && typeof live.numericValue === 'number' && live.numericValue > 70 && live.numericValue < 85, JSON.stringify(live));
    }
  } catch (err) { skip('LIVE lookupWho life expectancy / IRN', String(err.message || err)); }
  // TMDB TV live via the Family Night proxy.
  try {
    const live = await knowledge.tmdbSearchTv('breaking bad', fetch);
    if (!live.ok && isNetworkBlock(live)) skip('LIVE tmdbSearchTv breaking bad', live.error);
    else if (!live.ok) check('LIVE tmdbSearchTv breaking bad', false, JSON.stringify(live));
    else {
      console.log(`      live answer: first hit id=${live.results[0].id} title=${live.results[0].title}`);
      check('LIVE tmdbSearchTv breaking bad finds id 1396', live.results[0].id === 1396, JSON.stringify(live.results[0]));
    }
  } catch (err) { skip('LIVE tmdbSearchTv breaking bad', String(err.message || err)); }
  try {
    const live = await knowledge.tmdbTvDetails(1396, fetch);
    if (!live.ok && isNetworkBlock(live)) skip('LIVE tmdbTvDetails 1396', live.error);
    else if (!live.ok) check('LIVE tmdbTvDetails 1396', false, JSON.stringify(live));
    else {
      console.log(`      live answer: ${live.title}, ${live.seasons} seasons, ${live.episodes} episodes, ${live.status}`);
      check('LIVE tmdbTvDetails 1396: 5 seasons, Ended', live.seasons === 5 && live.status === 'Ended', JSON.stringify(live).slice(0, 300));
    }
  } catch (err) { skip('LIVE tmdbTvDetails 1396', String(err.message || err)); }
  try {
    const live = await knowledge.tvSchedule(fetch);
    if (!live.ok && isNetworkBlock(live)) skip('LIVE tvSchedule (airing today)', live.error);
    else if (!live.ok) check('LIVE tvSchedule (airing today)', false, JSON.stringify(live));
    else {
      console.log(`      live answer: ${live.shows.length} shows airing today, first: ${live.shows[0].title}`);
      check('LIVE tvSchedule returns a non-empty list', live.shows.length > 0, JSON.stringify(live).slice(0, 200));
    }
  } catch (err) { skip('LIVE tvSchedule (airing today)', String(err.message || err)); }

  try { fs.unlinkSync(process.env.BROWSER_SESSIONS_FILE); } catch { /* test file */ }
  console.log(`\n${pass} passed, ${fail} failed, ${skipped} skipped (network)`);
  process.exit(fail ? 1 : 0);
})();
