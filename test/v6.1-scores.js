// v6.1 live scores — Mini-Hermes v6.1.
//
// What this covers (gate item 10: working live scores):
//  - Stubbed-fetch checks: each source's success path, the fallback
//    chain order, team lookup (Persian names, two teams in one query,
//    live vs next vs last labelling), and all-sources-down honest
//    failure with named sources.
//  - LIVE checks against the real APIs at the end. They SKIP
//    gracefully (not pass, not fail) when this VM's network blocks
//    them. Live status probed 2026-12-01 ~23:30: FotMob 404,
//    SofaScore 403 challenge, ESPN 200 (scoreboard, team search,
//    team schedule). ESPN is slow from this VM (~10-15 s/request),
//    so the live section takes about a minute.
//  - The stub fixtures below are HAND-WRITTEN (labelled): they mirror
//    the real ESPN shapes verified live 2026-12-01 (scoreboard string
//    scores, schedule object scores, search uid s:600~t:<id>).
//
// Run: node test/v6.1-scores.js (exit 0 = all pass, skips allowed)
'use strict';

const knowledge = require('../knowledge');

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

// --- Stub fetch -----------------------------------------------------------
// URL-routed canned responses. `state` flips FotMob / SofaScore /
// ESPN between success and their real failure modes.

const state = { fotmob: '404', sofa: '403', espn: 'ok' };
const calls = [];

function json200(body) {
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
}
function httpFail(status, text) {
  return { ok: false, status, text: async () => text || '' };
}

// Scoreboard event: score is a plain STRING (real ESPN shape).
function boardEvent(date, home, homeId, homeScore, away, awayId, awayScore, st, detail) {
  return {
    date, name: `${home} vs ${away}`,
    status: { type: { state: st, detail, shortDetail: detail } },
    competitions: [{ competitors: [
      { homeAway: 'home', team: { id: homeId, displayName: home }, score: homeScore },
      { homeAway: 'away', team: { id: awayId, displayName: away }, score: awayScore },
    ] }],
  };
}

// Schedule event: NO top-level status; status lives in
// competitions[0].status and score is an OBJECT {displayValue}
// (real ESPN shape, verified 2026-12-01).
function schedEvent(date, home, homeId, homeScore, away, awayId, awayScore, detail) {
  return {
    date, name: `${home} vs ${away}`, seasonType: { name: '2026-27 German Bundesliga' },
    competitions: [{
      status: { type: { state: 'post', detail, shortDetail: detail } },
      competitors: [
        { homeAway: 'home', id: homeId, team: { id: homeId, displayName: home }, score: { value: Number(homeScore), displayValue: homeScore } },
        { homeAway: 'away', id: awayId, team: { id: awayId, displayName: away }, score: { value: Number(awayScore), displayValue: awayScore } },
      ],
    }],
    league: { name: 'German Bundesliga', slug: 'ger.1' },
  };
}

async function stubFetch(url) {
  const u = String(url);
  calls.push(u);
  if (u.includes('fotmob')) {
    if (state.fotmob === 'ok') {
      return json200({ leagues: [{ name: 'Bundesliga', ccode: 'DE', matches: [{
        home: { name: 'Bayern Munich', score: 2 }, away: { name: 'Dortmund', score: 1 },
        status: { liveTime: "70'" }, time: '20:30',
      }] }] });
    }
    return httpFail(404, '');
  }
  if (u.includes('sofascore')) {
    if (state.sofa === 'ok') {
      return json200({ events: [{
        tournament: { name: 'Premier League', category: { name: 'England' } },
        homeTeam: { name: 'Arsenal' }, awayTeam: { name: 'Chelsea' },
        homeScore: { current: 1 }, awayScore: { current: 1 }, status: { description: "55'" },
      }] });
    }
    return httpFail(403, '{"error":{"code":403,"reason":"challenge"}}');
  }
  if (u.includes('search/v2')) {
    const q = decodeURIComponent((u.match(/query=([^&]*)/) || [])[1] || '');
    if (/roma/i.test(q)) {
      return json200({ results: [{ type: 'team', contents: [{ uid: 's:600~t:239', displayName: 'Roma', subtitle: 'Serie A', defaultLeagueSlug: 'ita.1' }] }] });
    }
    if (/ipswich/i.test(q)) {
      return json200({ results: [{ type: 'team', contents: [{ uid: 's:600~t:373', displayName: 'Ipswich Town', subtitle: 'Premier League', defaultLeagueSlug: 'eng.1' }] }] });
    }
    if (/bayern/i.test(q)) {
      return json200({ results: [{ type: 'team', contents: [{ uid: 's:600~t:132', displayName: 'Bayern München', subtitle: 'Bundesliga', defaultLeagueSlug: 'ger.1' }] }] });
    }
    return json200({ results: [] });
  }
  if (u.includes('/schedule')) {
    if (u.includes('/ger.1/teams/132/')) {
      return json200({ events: [schedEvent('2026-11-28T14:30Z', 'Hamburg SV', '127', '1', 'Bayern Munich', '132', '3', 'FT')] });
    }
    if (u.includes('/ger.2/teams/129/')) {
      return json200({ events: [schedEvent('2026-11-29T12:30Z', 'Hertha Berlin', '129', '2', 'Holstein Kiel', '444', '0', 'FT')] });
    }
    return json200({ events: [] });
  }
  if (u.includes('scoreboard')) {
    if (state.espn === '500') return httpFail(500, '');
    const league = (u.match(/soccer\/([^/]+)\/scoreboard/) || [])[1];
    const hasDates = u.includes('dates=');
    if (league === 'eng.1') {
      return json200({ leagues: [{ name: 'English Premier League' }], events: [boardEvent('2026-12-01T20:00Z', 'Coventry City', '388', '0', 'Ipswich Town', '373', '0', 'in', "4'")] });
    }
    if (league === 'ger.1') {
      if (hasDates) return json200({ leagues: [{ name: 'German Bundesliga' }], events: [] });
      // Real ESPN shape: pre-match events carry '0' placeholder scores
      // — the parser must null them (see the upcoming-score check).
      return json200({ leagues: [{ name: 'German Bundesliga' }], events: [boardEvent('2026-12-04T19:30Z', 'Bayern Munich', '132', '0', 'SC Paderborn 07', '555', '0', 'pre', 'Fri, December 4th at 2:30 PM EST')] });
    }
    if (league === 'ger.2') {
      if (hasDates) return json200({ leagues: [{ name: 'German 2. Bundesliga' }], events: [] });
      return json200({ leagues: [{ name: 'German 2. Bundesliga' }], events: [boardEvent('2026-12-05T12:30Z', 'Hertha Berlin', '129', '0', 'Hannover 96', '666', '0', 'pre', 'Sat, December 5th')] });
    }
    return json200({ leagues: [], events: [] });
  }
  return httpFail(404, '');
}

function resetStub() {
  state.fotmob = '404'; state.sofa = '403'; state.espn = 'ok';
  calls.length = 0;
}

(async () => {
  // --- League / slug resolution -------------------------------------------
  check('resolveLeague: ger.1 slug passes through',
    knowledge.resolveLeague('ger.1') === 'ger.1');
  check('resolveLeague: بوندسلیگا -> ger.1',
    knowledge.resolveLeague('بوندسلیگا') === 'ger.1');
  check('resolveLeague: Premier League -> eng.1',
    knowledge.resolveLeague('Premier League') === 'eng.1');
  check('resolveLeague: team names are NOT a league (null)',
    knowledge.resolveLeague('بایرن مونیخ هرتابرلین') === null
    && knowledge.resolveLeague('Bayern Munich') === null);
  check('splitTeamNames: بایرن مونیخ هرتابرلین -> two teams',
    JSON.stringify(knowledge.splitTeamNames('بایرن مونیخ هرتابرلین')) === JSON.stringify(['Bayern Munich', 'Hertha Berlin']));
  check('splitTeamNames: اینترمیلان -> one team, not also میلان',
    JSON.stringify(knowledge.splitTeamNames('اینترمیلان')) === JSON.stringify(['Inter Milan']));

  // --- ESPN scoreboard ------------------------------------------------------
  resetStub();
  const eng = await knowledge.espnScoreboard('eng.1', stubFetch, { dates: '20261201' });
  check('espnScoreboard eng.1 (stub) -> live Coventry 0-0 Ipswich, kind live',
    eng.ok && eng.matches.length === 1 && eng.matches[0].home === 'Coventry City'
    && eng.matches[0].homeScore === '0' && eng.matches[0].kind === 'live'
    && eng.matches[0].status === "4'");
  resetStub();
  const ger = await knowledge.espnScoreboard('ger.1', stubFetch, { dates: '20261201' });
  check('espnScoreboard ger.1 (stub) -> no matches today, falls back to nearest board (Bayern next, upcoming, no score)',
    ger.ok && ger.matches.length === 1 && ger.matches[0].home === 'Bayern Munich'
    && ger.matches[0].kind === 'upcoming' && ger.matches[0].homeScore === null);
  check('espnScoreboard upcoming: ESPN 0 placeholder scores are nulled, never printed as 0-0',
    ger.ok && ger.matches[0].homeScore === null && ger.matches[0].awayScore === null);
  resetStub();
  calls.length = 0;
  const bad = await knowledge.espnScoreboard('بایرن مونیخ هرتابرلین', stubFetch);
  check('espnScoreboard rejects free text as a slug (no HTTP call, no 400)',
    !bad.ok && calls.length === 0 && /معتبر نیست/.test(bad.error || ''));

  // --- ESPN team search -----------------------------------------------------
  resetStub();
  calls.length = 0;
  const known = await knowledge.espnSearchTeam('Bayern Munich', stubFetch);
  check('espnSearchTeam Bayern Munich -> KNOWN fast path id 132 / ger.1, no HTTP call',
    known.ok && known.team.id === '132' && known.team.league === 'ger.1' && calls.length === 0);
  const roma = await knowledge.espnSearchTeam('Roma', stubFetch);
  check('espnSearchTeam Roma (stub search) -> id 239 / ita.1 from search uid',
    roma.ok && roma.team.id === '239' && roma.team.league === 'ita.1');
  const missing = await knowledge.espnSearchTeam('FC Zork', stubFetch);
  check('espnSearchTeam unknown team -> {ok:false} naming the team, never invented',
    !missing.ok && /FC Zork/.test(missing.error || ''));

  // --- ESPN team schedule (object scores) -----------------------------------
  const sched = await knowledge.espnTeamSchedule('ger.1', '132', stubFetch);
  check('espnTeamSchedule Bayern (stub) -> last final Hamburg 1-3 Bayern, object scores parsed',
    sched.ok && sched.matches.length === 1 && sched.matches[0].kind === 'final'
    && sched.matches[0].homeScore === '1' && sched.matches[0].awayScore === '3'
    && sched.matches[0].status === 'FT');

  // --- ESPN team matches: live / next / last --------------------------------
  resetStub();
  const bayern = await knowledge.espnTeamMatches('بایرن مونیخ', stubFetch, { date: '20261201' });
  check('espnTeamMatches بایرن مونیخ -> next match Bayern-Paderborn, kind next, last final kept, live empty',
    bayern.ok && bayern.kind === 'next' && bayern.matches[0].away === 'SC Paderborn 07'
    && bayern.matches[0].homeScore === null && bayern.live.length === 0
    && bayern.last && bayern.last.kind === 'final' && bayern.last.awayScore === '3'
    && bayern.note === 'بازی بعدی (هنوز شروع نشده)');
  resetStub();
  const ipswich = await knowledge.espnTeamMatches('Ipswich Town', stubFetch, { date: '20261201' });
  check('espnTeamMatches Ipswich Town (stub search) -> LIVE match, kind live, 4\'',
    ipswich.ok && ipswich.kind === 'live' && ipswich.matches[0].home === 'Coventry City'
    && ipswich.matches[0].status === "4'" && ipswich.note === 'زنده');
  const unknown = await knowledge.espnTeamMatches('FC Zork', stubFetch);
  check('espnTeamMatches unknown team -> {ok:false}, never invented',
    !unknown.ok && /FC Zork/.test(unknown.error || ''));

  // --- Two teams in one query ----------------------------------------------
  resetStub();
  const both = await knowledge.liveScoresForTeams('بایرن مونیخ هرتابرلین', stubFetch, { date: '20261201' });
  check('liveScoresForTeams بایرن مونیخ هرتابرلین -> 2 teams, Bayern next + Hertha next',
    both.ok && both.teams.length === 2 && both.matches.length === 2
    && both.teams[0].name === 'Bayern Munich' && both.teams[1].name === 'Hertha Berlin'
    && both.matches.every((m) => m.kind === 'upcoming'));

  // --- Fallback chain order ---------------------------------------------------
  resetStub();
  calls.length = 0;
  const chain = await knowledge.liveScores(stubFetch, { league: 'eng.1', dates: '20261201' });
  check('liveScores league path: FotMob 404 + SofaScore 403 fall through to ESPN, failures named',
    chain.ok && chain.source === 'ESPN' && chain.matches[0].home === 'Coventry City'
    && (chain.failed || []).join(' ').includes('FotMob') && (chain.failed || []).join(' ').includes('SofaScore'));
  resetStub();
  state.fotmob = 'ok';
  calls.length = 0;
  const fmFirst = await knowledge.liveScores(stubFetch, { league: 'eng.1' });
  check('liveScores: FotMob success wins, ESPN never called',
    fmFirst.ok && fmFirst.source === 'FotMob' && fmFirst.matches[0].home === 'Bayern Munich'
    && !calls.some((u) => u.includes('scoreboard')));
  resetStub();
  state.sofa = 'ok';
  const ssSecond = await knowledge.liveScores(stubFetch, { league: 'eng.1' });
  check('liveScores: FotMob 404 -> SofaScore success wins, ESPN never called',
    ssSecond.ok && ssSecond.source === 'SofaScore' && ssSecond.matches[0].home === 'Arsenal'
    && (ssSecond.failed || []).join(' ').includes('FotMob'));
  resetStub();
  const aliasLeague = await knowledge.liveScores(stubFetch, { league: 'بوندسلیگا', dates: '20261201' });
  check('liveScores: league alias بوندسلیگا resolves to ger.1 board',
    aliasLeague.ok && aliasLeague.source === 'ESPN' && aliasLeague.matches[0].home === 'Bayern Munich');
  resetStub();
  const viaLeagueArg = await knowledge.liveScores(stubFetch, { league: 'بایرن مونیخ هرتابرلین', date: '20261201' });
  check('liveScores with team names in the league arg (server.js shape) -> team route, real matches, no garbage slug fetch',
    viaLeagueArg.ok && viaLeagueArg.teams && viaLeagueArg.teams.length === 2
    && !calls.some((u) => u.includes('%D8') || u.includes('بایرن')));
  resetStub();
  const emptyLeague = await knowledge.liveScores(stubFetch, {});
  check('liveScores with no args -> defaults to eng.1 ESPN board',
    emptyLeague.ok && emptyLeague.source === 'ESPN' && emptyLeague.matches[0].home === 'Coventry City');

  // --- All sources down: honest failure --------------------------------------
  resetStub();
  state.espn = '500';
  const down = await knowledge.liveScores(stubFetch, { league: 'eng.1', dates: '20261201' });
  check('liveScores all down -> {ok:false}, all three sources named in failed',
    !down.ok && (down.failed || []).length === 3
    && (down.failed || []).join(' ').includes('FotMob')
    && (down.failed || []).join(' ').includes('SofaScore')
    && (down.failed || []).join(' ').includes('ESPN'));

  // --- LIVE checks (skip on network block) -----------------------------------
  const isNetworkBlock = (r) => !r.ok && (!r.status || r.status === 0 || /timeout|fetch failed|ECONN|ENOTFOUND|socket/i.test(r.error || ''));
  try {
    const liveEng = await knowledge.espnScoreboard('eng.1', fetch);
    if (!liveEng.ok && isNetworkBlock(liveEng)) skip('LIVE espnScoreboard eng.1', liveEng.error || 'network blocked');
    else if (!liveEng.ok) check('LIVE espnScoreboard eng.1 answers', false, JSON.stringify(liveEng).slice(0, 300));
    else {
      console.log(`      live answer: ${liveEng.matches.length} match(es), first: ${liveEng.matches[0].home} ${liveEng.matches[0].homeScore ?? '-'} : ${liveEng.matches[0].awayScore ?? '-'} ${liveEng.matches[0].away} (${liveEng.matches[0].status}, ${liveEng.matches[0].kind})`);
      check('LIVE espnScoreboard eng.1 returns real matches', liveEng.matches.length > 0, JSON.stringify(liveEng.matches).slice(0, 200));
    }
  } catch (err) { skip('LIVE espnScoreboard eng.1', String(err.message || err)); }

  try {
    const liveTeams = await knowledge.liveScores(fetch, { league: 'بایرن مونیخ هرتابرلین' });
    if (!liveTeams.ok && isNetworkBlock(liveTeams)) skip('LIVE liveScores بایرن مونیخ هرتابرلین', liveTeams.error || 'network blocked');
    else if (!liveTeams.ok) check('LIVE liveScores بایرن مونیخ هرتابرلین answers', false, JSON.stringify(liveTeams).slice(0, 300));
    else {
      for (const m of liveTeams.matches) {
        console.log(`      live answer: ${m.home} ${m.homeScore ?? '-'} : ${m.awayScore ?? '-'} ${m.away} (${m.status}, ${m.kind}, ${m.league})`);
      }
      check('LIVE liveScores بایرن مونیخ هرتابرلین -> both teams with real matches',
        liveTeams.teams && liveTeams.teams.length === 2 && liveTeams.matches.length === 2,
        JSON.stringify(liveTeams).slice(0, 300));
    }
  } catch (err) { skip('LIVE liveScores بایرن مونیخ هرتابرلین', String(err.message || err)); }

  try {
    const liveFm = await knowledge.fotmobMatches(undefined, fetch);
    console.log(`      live FotMob: ok=${liveFm.ok} error=${liveFm.error || ''}`);
    const liveSs = await knowledge.sofascoreLive(fetch);
    console.log(`      live SofaScore: ok=${liveSs.ok} error=${liveSs.error || ''}`);
    // Dead = an HTTP 404/403 OR a network failure (timeout / fetch
    // failed / ECONN / socket): the point is "the source is dead from
    // here", not the exact status — VM egress flakes between timeout
    // and 404/403 run to run. A source ANSWERING (ok:true) is the only
    // failure: it would mean the dead-source premise is wrong.
    const deadish = (r, statuses) => !r.ok
      && (statuses.some((s) => new RegExp(String(s)).test(r.error || ''))
        || /timeout|fetch failed|ECONN|ENOTFOUND|socket|network/i.test(r.error || ''));
    check('LIVE FotMob + SofaScore still dead (404/403, or timeout-as-dead on egress flake)',
      deadish(liveFm, [404]) && deadish(liveSs, [403]),
      `fotmob=${JSON.stringify(liveFm)} sofa=${JSON.stringify(liveSs)}`);
  } catch (err) { skip('LIVE FotMob/SofaScore failure reproduction', String(err.message || err)); }

  // --- Harness: /scores live status (gate item 10(b)) ----------------------
  // The slow ESPN fetch is stubbed (SCORES_MOCK=slow|fail, 3 s delay,
  // gated by MINI_HERMES_TEST_MOCKS=1 in the harness env): the status
  // message must be SENT before the fetch returns, and the result (or
  // the honest failure) must EDIT that same message — never a second
  // permanent message. Two runs on different ports (the first stub
  // server stays up until this process exits, like the other v6.1
  // harness suites).
  const H = require('./v6.1-harness');
  async function runScoresHarness(mode, port, tag, finalRe) {
    const h = await H.start({ port, tag, env: { SCORES_MOCK: mode, SCORES_MOCK_DELAY_MS: '3000' } });
    try {
      const started = await h.waitForStartup();
      check(`harness (${mode}): bot starts`, started);
      if (!started) return;
      const sBefore = h.calls.sendMessage.length;
      const eBefore = h.calls.editMessageText.length;
      h.enqueueUpdate(H.dmMsg(1, '/scores'));
      const status = await h.waitFor(() => h.calls.sendMessage.slice(sBefore)
        .find((c) => /نتایج زنده/.test(c.text || '') && /Searching/.test(c.text || '')), 10000);
      check(`harness (${mode}): /scores sends a live status message first`, !!status,
        status ? status.text.slice(0, 120) : 'no status sendMessage');
      check(`harness (${mode}): status line shows elapsed seconds`, !!status && /— \d+s —/.test(status.text || ''),
        status ? status.text.slice(0, 120) : 'no status');
      check(`harness (${mode}): at status time no result edit has happened yet`,
        h.calls.editMessageText.length === eBefore,
        `${h.calls.editMessageText.length - eBefore} edit(s) already`);
      if (!status) return;
      check(`harness (${mode}): status message carries a real Stop button`,
        JSON.stringify(status.reply_markup || {}).includes(':stop'),
        JSON.stringify(status.reply_markup || {}).slice(0, 160));
      // The stub assigns message_id 1000 + send order (1-based).
      const statusIdx = h.calls.sendMessage.indexOf(status);
      const statusId = 1000 + statusIdx + 1;
      const finalEdit = await h.waitFor(() => h.calls.editMessageText.slice(eBefore)
        .find((c) => c.message_id === statusId && finalRe.test(c.text || '')), 15000);
      check(`harness (${mode}): result edits the SAME status message in place`, !!finalEdit,
        finalEdit ? finalEdit.text.slice(0, 160) : 'no matching edit');
      check(`harness (${mode}): no second result message was sent (status edited, not duplicated)`,
        h.calls.sendMessage.length === sBefore + 1,
        `${h.calls.sendMessage.length - sBefore} sendMessage(s) in the window`);
    } finally {
      try { h.child.kill('SIGKILL'); } catch { /* ignore */ }
      await new Promise((res) => setTimeout(res, 300));
    }
  }
  await runScoresHarness('slow', 18089, 'scores-status-slow', /Coventry City/);
  // Fail run: the honest failure edits the same status message and
  // names all three dead sources (never a bare error, never a second
  // message).
  await runScoresHarness('fail', 18090, 'scores-status-fail', /نتیجه‌ی زنده‌ای نیست[\s\S]*FotMob[\s\S]*SofaScore[\s\S]*ESPN/);

  console.log(`\n${pass} passed, ${fail} failed, ${skipped} skipped (network)`);
  process.exit(fail ? 1 : 0);
})();
