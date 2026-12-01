// v5: web search must survive DuckDuckGo being bot-blocked (HTTP 202 with
// zero results from datacentre IPs — probed 2026-12-01). The fallback is
// Bing RSS (/search?format=rss), verified live the same day: 8 real results
// with real links for "tehran weather". These tests use an injected fake
// fetch (no network): DDG dead + Bing alive -> Bing results; all dead ->
// honest ok:false; DDG alive -> DDG wins, Bing never called.
// Run: node test/v5-live.js (exit 0 = all pass)
'use strict';

process.env.LIVE_DDG_BASE = 'https://ddg.test';
process.env.LIVE_DDG_LITE_BASE = 'https://ddg-lite.test';
process.env.LIVE_BING_BASE = 'https://bing.test';

const live = require('../live');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}

const BING_RSS = '<?xml version="1.0" encoding="utf-8" ?>'
  + '<rss version="2.0"><channel><title>Bing: test</title>'
  + '<item><title>First Result</title><link>https://example.com/one</link><description>First snippet</description></item>'
  + '<item><title>Second &amp; Result</title><link>https://example.org/two</link><description>Second snippet</description></item>'
  + '<item><title>Relative Link</title><link>/relative/path</link><description>dropped</description></item>'
  + '</channel></rss>';

const DDG_HTML = '<html><body><a class="result__a" href="https://example.com/ddg">DDG Title</a>'
  + '<a class="result__snippet" href="#">DDG snippet</a></body></html>';

function fakeFetch(routes) {
  return async (url) => {
    for (const [prefix, res] of routes) {
      if (url.startsWith(prefix)) {
        return { ok: res.ok, status: res.status || 200, text: async () => res.text || '' };
      }
    }
    return { ok: false, status: 404, text: async () => '' };
  };
}

(async () => {
  // 1. Parser unit checks (real Bing RSS shape).
  const parsed = live.parseBingRss(BING_RSS);
  check('parseBingRss returns 2 real items (relative link dropped)', parsed.length === 2, `got ${parsed.length}`);
  check('parseBingRss keeps real URLs', parsed[0] && parsed[0].url === 'https://example.com/one', parsed[0] && parsed[0].url);
  check('parseBingRss decodes &amp; in titles', parsed[1] && parsed[1].title === 'Second & Result', parsed[1] && parsed[1].title);
  check('parseBingRss keeps snippets', parsed[0] && parsed[0].snippet === 'First snippet', parsed[0] && parsed[0].snippet);
  check('parseBingRss ignores junk', live.parseBingRss('not xml at all').length === 0);

  // 2. DDG dead (202, empty) + Bing alive -> Bing results.
  const deadDdg = fakeFetch([
    ['https://ddg.test', { ok: false, status: 202, text: '' }],
    ['https://ddg-lite.test', { ok: false, status: 202, text: '' }],
    ['https://bing.test', { ok: true, text: BING_RSS }],
  ]);
  const r1 = await live.searchWeb('tehran weather', deadDdg);
  check('searchWeb falls back to Bing when DDG is bot-blocked', r1.ok === true && r1.source === 'Bing' && r1.results.length === 2,
    JSON.stringify({ ok: r1.ok, source: r1.source, n: (r1.results || []).length }));

  // 3. All three dead -> honest failure, never invented results.
  const allDead = fakeFetch([
    ['https://ddg.test', { ok: false, status: 202, text: '' }],
    ['https://ddg-lite.test', { ok: false, status: 500, text: '' }],
    ['https://bing.test', { ok: false, status: 500, text: '' }],
  ]);
  const r2 = await live.searchWeb('tehran weather', allDead);
  check('searchWeb all-dead returns ok:false with a reason', r2.ok === false && typeof r2.error === 'string' && r2.error.length > 0,
    JSON.stringify(r2));

  // 4. DDG alive -> DDG wins, Bing never fetched.
  let bingCalled = false;
  const countingFetch = async (url) => {
    if (url.startsWith('https://bing.test')) bingCalled = true;
    if (url.startsWith('https://ddg.test')) return { ok: true, status: 200, text: async () => DDG_HTML };
    return { ok: false, status: 404, text: async () => '' };
  };
  const r3 = await live.searchWeb('test', countingFetch);
  check('searchWeb uses DDG first when it answers', r3.ok === true && r3.source === 'DuckDuckGo' && !bingCalled,
    JSON.stringify({ ok: r3.ok, source: r3.source, bingCalled }));

  // 5. Empty query -> honest failure.
  const r4 = await live.searchWeb('   ', deadDdg);
  check('searchWeb empty query returns ok:false', r4.ok === false);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
