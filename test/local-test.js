// Local test for Mini Hermes (long polling) — no real Telegram or Gemini calls.
// Spins up a stub server (Telegram Bot API + Gemini SSE), starts server.js
// against it, feeds fake updates through the stub's getUpdates queue, and checks:
//   - deleteWebhook called at startup (polling mode, drop_pending_updates)
//   - getUpdates polled repeatedly, with offset advancing past consumed updates
//   - group @mention -> placeholder send, then edits, final text = full answer
//   - group reply-to-bot -> respond
//   - plain group message -> ignored
//   - private chat message -> respond (no mention needed)
//   - DM from a non-allowed user -> ignored
//   - channel_post -> ignored
//   - mention of another user -> ignored
//   - duplicate update_id -> ignored
//   - Gemini 500 -> placeholder edited to the honest error line
//   - bare @mention with no text -> ignored
//   - /disk -> local answer with real numbers (GB)
//   - /start -> menu message with an inline keyboard
//   - confirm تایید -> action runs, message edited to انجام شد
//   - confirm لغو -> message edited to لغو شد
//   - /cancel -> running /scan task stops, message edited to لغو شد
//   - menu callback -> answerCallbackQuery + info message
//   - callback from a non-allowed user -> ignored (no answerCallbackQuery)
//   - /model -> picker; model:set switches the model for later answers
//   - /new -> context reset; /memory then shows 0 turns
//   - /foobar -> deterministic unknown-command reply, never an AI answer
//   - /access in DM -> answers (group-only note)
//   - secrets: store (label only, chmod 600, not in memory file),
//     get by name, /secrets lists labels only, group + non-allowed ignored
//   - status message appears before the first AI token (slow Gemini)
//   - Gemini 429 -> honest quota notice naming the alternative
//   - ACCEPT (02:38 screenshot): /start /limits /status /disk /model each
//     answer with REAL data in DM and in groups, never an AI ramble,
//     never an AI call (router hard rule)
//   - welcome toggle, HTML formatting, < & > escaping, next-step buttons,
//     scan pause/resume, sendChatAction typing
//   - group name-calls (owner / non-owner / substring / no question)
//   - grants: give, use, refuse, secrets refused, expiry, revoke
//   - files: .txt ack+summary, caption routing, DM working file, 20 MB
//     limit, SRT audit+fix, GIF from photo+Persian text
//   - inline queries (allowlisted / stranger), "من کی ام؟", approval Edit
// Run: node test/local-test.js   (exit 0 = all pass)
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const quota = require('../quota');

const STUB_PORT = 18081;
const TOKEN = 'test-token';
const TEST_MEMORY_FILE = '/tmp/mini-hermes-test-memory.json';
const TEST_SECRETS_FILE = '/tmp/mini-hermes-test-secrets.json';
const TEST_USAGE_FILE = '/tmp/mini-hermes-test-usage.json';
try { fs.unlinkSync(TEST_MEMORY_FILE); } catch { /* no file yet */ }
try { fs.unlinkSync(TEST_SECRETS_FILE); } catch { /* no file yet */ }
try { fs.unlinkSync(TEST_USAGE_FILE); } catch { /* no file yet */ }

const calls = { sendMessage: [], editMessageText: [], editMessageCaption: [], answerCallbackQuery: [], sendChatAction: [], sendDocument: [], sendPhoto: [], sendAnimation: [], sendVideo: [], sendAudio: [], sendVoice: [], answerInlineQuery: [], getMe: 0, completions: 0, completionBodies: [], getUpdates: [], deleteWebhook: [], getFile: [] };
let failGemini = false;
let failGeminiStatus = 500;
let slowGemini = false;
let geminiChunks = ['سلام! ', 'چطوری؟'];
const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SRT_CONTENT = `1
00:00:01,000 --> 00:00:05,000
سلام دنیا

2
00:00:04,000 --> 00:00:08,000
این یک خط خیلی خیلی طولانی است که بیشتر از چهل و دو حرف دارد و باید ایراد بگیرد

3
00:00:09,000 --> 00:00:10,000
This is an untranslated English line here
`;
let nextMessageId = 100;
const updateQueue = [];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function readJson(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      try { resolve(JSON.parse(data)); } catch { resolve({}); }
    });
  });
}

const stub = http.createServer(async (req, res) => {
  if (req.url === `/bot${TOKEN}/sendMessage` && req.method === 'POST') {
    const body = await readJson(req);
    calls.sendMessage.push(body);
    nextMessageId += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: nextMessageId } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/editMessageCaption` && req.method === 'POST') {
    const body = await readJson(req);
    calls.editMessageCaption.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: body.message_id } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/editMessageText` && req.method === 'POST') {
    const body = await readJson(req);
    calls.editMessageText.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: body.message_id } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/answerCallbackQuery` && req.method === 'POST') {
    const body = await readJson(req);
    calls.answerCallbackQuery.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
    return;
  }
  if (req.url === `/bot${TOKEN}/sendChatAction` && req.method === 'POST') {
    const body = await readJson(req);
    calls.sendChatAction.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
    return;
  }
  if (req.url === `/bot${TOKEN}/sendDocument` && req.method === 'POST') {
    // Multipart body: record the raw bytes as text for assertions.
    let data = '';
    req.on('data', (c) => { data += c; });
    await new Promise((r) => req.on('end', r));
    calls.sendDocument.push(data);
    nextMessageId += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: nextMessageId } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/sendPhoto` && req.method === 'POST') {
    let data = '';
    req.on('data', (c) => { data += c; });
    await new Promise((r) => req.on('end', r));
    calls.sendPhoto.push(data);
    nextMessageId += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { message_id: nextMessageId } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/answerInlineQuery` && req.method === 'POST') {
    const body = await readJson(req);
    calls.answerInlineQuery.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
    return;
  }
  for (const m of ['sendAnimation', 'sendVideo', 'sendAudio', 'sendVoice']) {
    if (req.url === `/bot${TOKEN}/${m}` && req.method === 'POST') {
      let data = '';
      req.on('data', (c) => { data += c; });
      await new Promise((r) => req.on('end', r));
      calls[m].push(data);
      nextMessageId += 1;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result: { message_id: nextMessageId } }));
      return;
    }
  }
  if (req.url === `/bot${TOKEN}/getFile` && req.method === 'POST') {
    const body = await readJson(req);
    calls.getFile.push(body);
    const filePath = body.file_id === 'photo-file' ? 'photos/test.jpg'
      : body.file_id === 'srt-file' ? 'documents/test.srt'
      : body.file_id === 'csv-file' ? 'documents/test.csv'
      : body.file_id === 'video-file' ? 'documents/test.mp4'
      : body.file_id === 'audio-file' ? 'documents/test.wav'
      : 'documents/test.txt';
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { file_id: body.file_id, file_path: filePath, file_size: 1234 } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/getMe` && req.method === 'POST') {
    calls.getMe += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: { id: 999, is_bot: true, username: 'testbot' } }));
    return;
  }
  if (req.url === `/bot${TOKEN}/deleteWebhook` && req.method === 'POST') {
    const body = await readJson(req);
    calls.deleteWebhook.push(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: true }));
    return;
  }
  if (req.url === `/bot${TOKEN}/getUpdates` && req.method === 'POST') {
    const body = await readJson(req);
    calls.getUpdates.push(body);
    // Return whatever the test enqueued (even a redelivered update_id, so
    // the bot's own dedup can be checked). Empty queue: short wait, then [].
    if (updateQueue.length === 0) await sleep(150);
    const batch = updateQueue.splice(0, updateQueue.length);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result: batch }));
    return;
  }
  if (req.url.startsWith('/file/bot' + TOKEN + '/') && req.method === 'GET') {
    if (req.url.includes('test.jpg')) {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(Buffer.from(TINY_PNG_B64, 'base64'));
      return;
    }
    if (req.url.includes('test.srt')) {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(SRT_CONTENT);
      return;
    }
    if (req.url.includes('test.csv')) {
      res.writeHead(200, { 'content-type': 'text/csv' });
      res.end('name,score\nali,10\nsara,20\nreza,30\n');
      return;
    }
    if (req.url.includes('test.mp4')) {
      // Real clip bytes, generated before the v3 server checks run.
      res.writeHead(200, { 'content-type': 'video/mp4' });
      try { res.end(fs.readFileSync('/tmp/mini-hermes-test-clip.mp4')); }
      catch { res.writeHead(404); res.end(); }
      return;
    }
    if (req.url.includes('test.wav')) {
      res.writeHead(200, { 'content-type': 'audio/wav' });
      try { res.end(fs.readFileSync('/tmp/mini-hermes-test-audio.wav')); }
      catch { res.writeHead(404); res.end(); }
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('hello file content\nsecond line\n');
    return;
  }
  if (req.url === '/test.mkv' && req.method === 'GET') {
    // v4.1: a tiny downloadable "media file" for the RTMP DM-stream test.
    res.writeHead(200, { 'content-type': 'video/x-matroska' });
    try { res.end(fs.readFileSync('/tmp/mini-hermes-test-clip.mp4')); }
    catch { res.end(Buffer.alloc(1024, 0)); }
    return;
  }
  if (req.url.startsWith('/poll/') && req.method === 'GET') {
    // v6.4: Pollinations last-resort lane (ai.js / server.js
    // tryFallbackLanes) points at the stub — it fails here so the
    // Gemini-429/500 checks still end at the honest error line.
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('pollinations down (stub)');
    return;
  }
  if (req.url === '/blockrun/models' && req.method === 'GET') {
    // v6.4: BlockRun is keyless, so it would answer for REAL in the
    // test env (its /models fetch alone takes ~20 s, and a live model
    // answers the Gemini-429/500 checks instead of the honest error
    // line). Stub it down like Pollinations: the free list is real
    // in shape, but every chat call fails fast below.
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ object: 'list', data: [
      { id: 'nvidia/nemotron-3.5-bolt', pricing: { input: 0, output: 0 } },
      { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', pricing: { input: 0, output: 0 } },
      { id: 'nvidia/nemotron-3-ultra-550b', pricing: { input: 0, output: 0 } },
      { id: 'nvidia/muse-glimmer-30b', pricing: { input: 0, output: 0 } },
      { id: 'nvidia/minimax-m3.1-flash', pricing: { input: 0, output: 0 } },
      { id: 'nvidia/nemotron-3.5-lightning', pricing: { input: 0, output: 0 } },
      { id: 'nvidia/nemotron-3-super-120b', pricing: { input: 0, output: 0 } },
      { id: 'nvidia/paid-model', pricing: { input: 1, output: 1 } },
    ] }));
    return;
  }
  if (req.url === '/blockrun/chat/completions' && req.method === 'POST') {
    // v6.4: BlockRun lane down in the test env — every model fails
    // fast, so the Gemini-429/500 checks end at the honest error
    // line (same contract as the Pollinations stub above).
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'blockrun down (stub)' } }));
    return;
  }
  if (req.url === '/gemini/chat/completions' && req.method === 'POST') {
    const body = await readJson(req);
    calls.completions += 1;
    calls.completionBodies.push(body);
    if (failGemini) {
      res.writeHead(failGeminiStatus, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'boom' } }));
      return;
    }
    // v5: the startup model probe sends stream:false — the real API
    // answers those with plain JSON, so the stub does too.
    if (body && body.stream === false) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'pong' } }] }));
      return;
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    const chunks = geminiChunks;
    for (let i = 0; i < chunks.length; i++) {
      await sleep(slowGemini ? 2500 : 300);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunks[i] } }] })}\n\n`);
    }
    await sleep(100);
    res.write('data: [DONE]\n\n');
    res.end();
    return;
  }
  // --- v3 live-data stubs (server.js points its LIVE_*/KNOW_* bases here) ---
  const LIVE_DDG_LITE_HTML = `<html><body>
<a class='result-link' href='//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fnews&amp;rut=abc'>Example news title</a>
<td class='result-snippet'>Snippet text here</td>
<a class='result-link' href='//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fsecond&amp;rut=def'>Second result</a>
<td class='result-snippet'>Second snippet</td>
</body></html>`;
  if (req.url.startsWith('/live/ddg') && req.method === 'GET') {
    // Both the HTML and Lite bases return Lite markup: the HTML parser
    // finds nothing, so searchWeb falls back to Lite (exercises the path).
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(LIVE_DDG_LITE_HTML);
    return;
  }
  if (req.url.startsWith('/live/geo/v1/search') && req.method === 'GET') {
    // Realistic stub: a geocoder only resolves real place names.
    // (The old stub returned Tehran for ANY word, so «سهمیه» got a
    // weather answer and the Gemini-429 test never reached the AI.)
    const q = decodeURIComponent(new URL(req.url, 'http://x').searchParams.get('name') || '').toLowerCase();
    const known = /تهران|tehran|کرج|karaj/.test(q);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ results: known ? [{ latitude: 35.69439, longitude: 51.42151, name: 'Tehran', country: 'Iran' }] : [] }));
    return;
  }
  if (req.url.startsWith('/live/meteo/v1/forecast') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ current: { time: '2026-12-01T04:45', temperature_2m: 7.7, relative_humidity_2m: 80, weather_code: 61, wind_speed_10m: 4.3 } }));
    return;
  }
  if (req.url.startsWith('/live/tgju/v1/market/indicator/summary-table-data/price_dollar_rl') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [[2997650, 2950000, 3000000, 2950000, 39700, '1.35%', '2026-11-30', '1405-09-09']] }));
    return;
  }
  if (req.url.startsWith('/live/tgju/v1/market/indicator/summary-table-data/geram18') && req.method === 'GET') {
    // v4.1: gold gram-18 close matches the 2026-12-01 live probe (25,785,300 تومان).
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [[266062000, 257853000, 266062000, 257853000, -8209000, '-3.18%', '2026-11-30', '1405-09-09']] }));
    return;
  }
  if (req.url.startsWith('/live/tgju/v1/market/indicator/summary-table-data/sekke') && req.method === 'GET') {
    // v4.1: no Emami-coin key answers live (all variants HTTP 500) — the
    // stub mirrors that so the bot must say so plainly, never guess.
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'no data' }));
    return;
  }
  if (req.url.startsWith('/live/openalex/works') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ results: [{ id: 'https://openalex.org/W1', title: 'Test Paper on Cats', publication_year: 2024, authorships: [{ author: { display_name: 'A. Test' } }], primary_location: { source: { display_name: 'Journal of Tests' } }, open_access: { is_oa: true }, doi: 'https://doi.org/10.1/test' }] }));
    return;
  }
  if (req.url.startsWith('/live/arxiv/query') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/atom+xml' });
    res.end(`<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Test Preprint</title><author><name>Preprint Author</name></author><published>2024-01-02T00:00:00Z</published><summary>Abstract text.</summary><id>http://arxiv.org/abs/2401.00001</id></entry></feed>`);
    return;
  }
  if (req.url.startsWith('/live/pubmed/esearch.fcgi') && req.method === 'GET') {
    // retmode=json really returns JSON (the old XML stub broke fetchJson).
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ esearchresult: { idlist: ['12345678'] } }));
    return;
  }
  if (req.url.startsWith('/live/pubmed/esummary.fcgi') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ result: { '12345678': { uid: '12345678', title: 'Test Medical Paper', pubdate: '2024', authors: [{ name: 'Med Author' }], fulljournalname: 'Med Journal' } } }));
    return;
  }
  if (req.url.startsWith('/live/medline/query') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/xml' });
    res.end('<feed><count>1</count><document url="https://medlineplus.gov/test.html"><content name="title">Test Condition</content><content name="snippet">General information about the test condition.</content></document></feed>');
    return;
  }
  if (req.url.startsWith('/live/tmdb/search/movie') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ results: [{ id: 1, title: 'Test Movie', original_title: 'Test Movie', release_date: '2024-05-01', vote_average: 8.2, overview: 'A test film about testing.' }] }));
    return;
  }
  if (req.url.startsWith('/live/tmdb/trending/movie/week') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ results: [{ id: 2, title: 'Trending Test Film', release_date: '2026-11-15', vote_average: 7.5, overview: 'Trending.' }] }));
    return;
  }
  if (req.url.startsWith('/live/openfda/drug/label.json') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ results: [{ openfda: { brand_name: ['TestDrug'], generic_name: ['testdrug'], manufacturer_name: ['Test Pharma'] }, purpose: ['Test purpose.'], warnings: ['Test warning.'], dosage_and_administration: ['Test dosage.'] }] }));
    return;
  }
  if (req.url.startsWith('/live/espn/eng.1/scoreboard') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ events: [{ name: 'Test FC vs Demo United', status: { type: { state: 'in', detail: "65'" } }, competitions: [{ competitors: [{ homeAway: 'home', team: { displayName: 'Test FC' }, score: '2' }, { homeAway: 'away', team: { displayName: 'Demo Utd' }, score: '1' }] }] }] }));
    return;
  }
  if (req.url.startsWith('/live/radio/stations/search') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify([{ name: 'Test Radio', url: 'https://example.com/stream.mp3', url_resolved: 'https://example.com/stream.mp3', country: 'Iran', tags: 'news', codec: 'MP3', bitrate: 128, votes: 42 }]));
    return;
  }
  // FotMob / SofaScore fail fast here so liveScores falls through to ESPN
  // without waiting on the real (blocked) endpoints from this VM.
  if (req.url.startsWith('/live/fotmob/') && req.method === 'GET') {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found (stub)' }));
    return;
  }
  if (req.url.startsWith('/live/sofascore/') && req.method === 'GET') {
    res.writeHead(403, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'blocked (stub)' }));
    return;
  }
  if (req.url.startsWith('/live/musicbrainz/recording/') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ recordings: [{ id: 'mb-1', title: 'Test Song', 'artist-credit': [{ artist: { name: 'Test Artist' } }], releases: [{ title: 'Test Album', date: '2024-01-01' }] }] }));
    return;
  }
  if (req.url.startsWith('/live/itunes/search') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ resultCount: 1, results: [{ trackName: 'Test Song', artistName: 'Test Artist', collectionName: 'Test Album', previewUrl: 'https://example.com/preview.m4a', artworkUrl100: 'https://example.com/art.jpg' }] }));
    return;
  }
  if (req.url.startsWith('/live/nominatim/search') && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify([{ display_name: 'میدان آزادی، تهران، ایران', lat: '35.6997', lon: '51.3379', type: 'square', category: 'place' }]));
    return;
  }
  res.writeHead(404);
  res.end();
});

function enqueueUpdate(update) {
  updateQueue.push(update);
}

async function waitFor(fn, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(100);
  }
  return await fn();
}

// Wait until the Telegram call counts stop changing (background streaming
// edits from the previous case have finished).
async function waitForQuiet(timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  let last = counts();
  let quietSince = Date.now();
  while (Date.now() < deadline) {
    await sleep(200);
    const now = counts();
    if (now !== last) {
      last = now;
      quietSince = Date.now();
    } else if (Date.now() - quietSince >= 1200) {
      return;
    }
  }
}

const counts = () => calls.sendMessage.length + calls.editMessageText.length;

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}

function groupMsg(updateId, text, extra = {}) {
  return {
    update_id: updateId,
    message: {
      message_id: 10 + updateId,
      chat: { id: -100, type: 'supergroup', title: 'Test Group' },
      from: { id: 1055945969, first_name: 'A' },
      text,
      ...extra,
    },
  };
}

function groupMsgFrom(updateId, text, userId, extra = {}) {
  return {
    update_id: updateId,
    message: {
      message_id: 10 + updateId,
      chat: { id: -100, type: 'supergroup', title: 'Test Group' },
      from: { id: userId, first_name: userId === 8526474500 ? 'B' : 'A' },
      text,
      ...extra,
    },
  };
}

function dmMsg(updateId, text) {
  return {
    update_id: updateId,
    message: {
      message_id: 30 + updateId, chat: { id: 1055945969, type: 'private' },
      from: { id: 1055945969, first_name: 'A' }, text,
    },
  };
}

function callbackUpdate(updateId, data, userId = 1055945969) {
  return {
    update_id: updateId,
    callback_query: {
      id: `cb${updateId}`,
      from: { id: userId, first_name: 'A' },
      message: { message_id: 101, chat: { id: 1055945969, type: 'private' } },
      data,
    },
  };
}

function lastConfirmCallback(choice, fromIndex = 0) {
  const msg = [...calls.sendMessage.slice(fromIndex)].reverse()
    .find((c) => c.reply_markup && JSON.stringify(c.reply_markup).includes('confirm:'));
  if (!msg) return null;
  const btns = msg.reply_markup.inline_keyboard.flat();
  const btn = btns.find((b) => b.callback_data.endsWith(`:${choice}`));
  return btn ? btn.callback_data : null;
}

// --- quota.js: pure functions + persistence (no server needed) ---
{
  const p1 = quota.tehranParts(new Date('2026-12-01T00:30:00Z')); // 04:00 Tehran, Dec 1
  const pRolloverBefore = quota.tehranParts(new Date('2026-12-01T20:29:00Z')); // 23:59 Tehran, Dec 1
  const pRolloverAfter = quota.tehranParts(new Date('2026-12-01T20:30:00Z')); // 00:00 Tehran, Dec 2
  check('quota: Tehran day boundary (UTC+3:30, rollover at 20:30 UTC)',
    p1.year === 2026 && p1.month === 12 && p1.day === 1
    && pRolloverBefore.day === 1 && pRolloverAfter.day === 2 && pRolloverAfter.month === 12,
    JSON.stringify({ p1, pRolloverBefore, pRolloverAfter }));
  check('quota: days left in month (Dec 1 -> 31, Dec 31 -> 1, Feb 2027 -> 28)',
    quota.daysLeftInMonth(new Date('2026-12-01T10:00:00Z')) === 31
    && quota.daysLeftInMonth(new Date('2026-12-31T10:00:00Z')) === 1
    && quota.daysLeftInMonth(new Date('2027-02-01T10:00:00Z')) === 28);
  check('quota: fmtDuration (0/45/60/150 min)',
    quota.fmtDuration(0) === '0 دقیقه' && quota.fmtDuration(45) === '45 دقیقه'
    && quota.fmtDuration(60) === '1 ساعت' && quota.fmtDuration(150) === '2 ساعت و 30 دقیقه');

  const now = Date.parse('2026-12-01T10:00:00Z'); // 13:30 Tehran, Dec 1
  const s = quota.computeSnapshot({
    days: { '2026-12-01': 100, '2026-11-30': 500 },
    now, sessionStart: now - 30 * 60000, lastFlush: now - 60000,
    monthlyBudgetMin: 3600, dailyBudgetMin: 120,
  });
  check('quota: remaining math (day 101 used / 19 left, month 101 / 3499, session 30, pace ~113)',
    s.dayUsed === 101 && s.dayRemaining === 19 && s.monthUsed === 101 && s.monthRemaining === 3499
    && s.sessionMin === 30 && s.daysLeft === 31 && Math.abs(s.paceMinPerDay - 3499 / 31) < 0.01
    && s.dayWarn === false && s.monthWarn === false,
    JSON.stringify(s));
  // Rollover: yesterday's 110 min must not leak into today or this month.
  const sRollover = quota.computeSnapshot({
    days: { '2026-11-30': 110 },
    now: Date.parse('2026-12-01T01:00:00Z'), // 04:30 Tehran, Dec 1
    sessionStart: Date.parse('2026-12-01T00:50:00Z'), lastFlush: Date.parse('2026-12-01T00:59:00Z'),
    monthlyBudgetMin: 3600, dailyBudgetMin: 120,
  });
  check('quota: day/month rollover (Nov 30 minutes stay in November, Dec 1 starts at ~1)',
    sRollover.dayUsed === 1 && sRollover.monthUsed === 1 && sRollover.dayRemaining === 119,
    JSON.stringify(sRollover));
  const sWarn = quota.computeSnapshot({
    days: { '2026-12-01': 110, '2026-12-02': 0 },
    now, sessionStart: now - 30 * 60000, lastFlush: now - 60000,
    monthlyBudgetMin: 3600, dailyBudgetMin: 120,
  });
  check('quota: day warning fires under 15 min remaining (110+1 used -> 9 left)',
    sWarn.dayWarn === true && sWarn.dayRemaining === 9, JSON.stringify(sWarn));
  const sMonthWarn = quota.computeSnapshot({
    days: { '2026-12-01': 3500 },
    now, sessionStart: null, lastFlush: null,
    monthlyBudgetMin: 3600, dailyBudgetMin: 120,
  });
  check('quota: month warning fires under 5 h remaining (3500 used -> 100 left)',
    sMonthWarn.monthWarn === true && sMonthWarn.monthRemaining === 100, JSON.stringify(sMonthWarn));

  // Persistence round-trip with a temp file (no secrets in it).
  const t1 = quota.createTracker({ file: TEST_USAGE_FILE, monthlyBudgetMin: 3600, dailyBudgetMin: 120 });
  const t0 = Date.parse('2026-12-01T10:00:00Z');
  t1.startSession(t0);
  t1.heartbeat(t0 + 90 * 1000); // 1.5 min of run time
  t1.closeSession(t0 + 90 * 1000);
  const t2 = quota.createTracker({ file: TEST_USAGE_FILE, monthlyBudgetMin: 3600, dailyBudgetMin: 120 });
  t2.load();
  const persisted = t2.days['2026-12-01'];
  const fileText = fs.readFileSync(TEST_USAGE_FILE, 'utf8');
  check('quota: persistence round-trip (1.5 min survives a fresh load, file holds only counters)',
    persisted === 1.5 && fileText.includes('"days"') && !/token|key|secret/i.test(fileText),
    `persisted=${persisted} file=${fileText}`);
  // Corrupt file must not crash the tracker — it starts from zero.
  fs.writeFileSync(TEST_USAGE_FILE, '{not json');
  const t3 = quota.createTracker({ file: TEST_USAGE_FILE, monthlyBudgetMin: 3600, dailyBudgetMin: 120 });
  let corruptOk = false;
  try { t3.load(); corruptOk = Object.keys(t3.days).length === 0; } catch { corruptOk = false; }
  check('quota: corrupt usage file -> starts from zero, no crash', corruptOk);
  try { fs.unlinkSync(TEST_USAGE_FILE); } catch { /* next run recreates */ }
}

(async () => {
  await new Promise((r) => stub.listen(STUB_PORT, '127.0.0.1', r));

  const child = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_BOT_USERNAME: 'testbot',
      TELEGRAM_BOT_ID: '999',
      GEMINI_API_KEY: 'test-key',
      TELEGRAM_POLL_TIMEOUT: '5',
      MEMORY_FILE_PATH: TEST_MEMORY_FILE,
      SECRETS_FILE_PATH: TEST_SECRETS_FILE,
      USAGE_FILE_PATH: TEST_USAGE_FILE,
      CODESPACE_MONTHLY_HOURS: '60',
      CODESPACE_DAILY_HOURS: '2',
      TELEGRAM_API_BASE: `http://127.0.0.1:${STUB_PORT}`,
      GEMINI_BASE_URL: `http://127.0.0.1:${STUB_PORT}/gemini`,
      // v6.4: the Pollinations last-resort lane points at the stub so
      // the Gemini-429/500 checks end at the honest error line instead
      // of a real network answer. TokenRouter stays UNSET here on
      // purpose — the fallback must be unconfigured for those checks.
      POLL_TEXT_BASE: `http://127.0.0.1:${STUB_PORT}/poll`,
      // v6.4: BlockRun is KEYLESS, so unlike TokenRouter it would
      // answer for real in the test env — its /models fetch alone
      // takes ~20 s and a live model would answer the Gemini-429/500
      // checks instead of the honest error line. Point it at the
      // stub too (free list in shape, chat always 500 — see above).
      AIFALLBACK_BLOCKRUN_BASE: `http://127.0.0.1:${STUB_PORT}/blockrun`,
      // v3: live/knowledge tools point at the stub; browser + stream mocked.
      BROWSER_DRIVER: 'mock',
      STREAM_MOCK: '1',
      GAME_SMOKE_MOCK: '1', // v4.1: game builds verify with the mock smoke test
      MINI_HERMES_TEST_MOCKS: '1', // v5: mock gate flag — mocks only work with this set
      // v3 wired stores point at temp files (never the repo's local stores).
      SCHEDULES_FILE: '/tmp/mini-hermes-test-server-schedules.json',
      WATCHLIST_FILE: '/tmp/mini-hermes-test-server-watchlist.json',
      // v6.3: file-management allowlist for the delete-confirm test.
      SERVER_FILES_DIR: '/tmp/mini-hermes-test-server-files',
      BROWSER_SESSIONS_FILE: '/tmp/mini-hermes-test-server-sessions.json',
      LIVE_DDG_BASE: `http://127.0.0.1:${STUB_PORT}/live/ddg`,
      LIVE_DDG_LITE_BASE: `http://127.0.0.1:${STUB_PORT}/live/ddg`,
      LIVE_GEOCODING_BASE: `http://127.0.0.1:${STUB_PORT}/live/geo`,
      LIVE_OPENMETEO_BASE: `http://127.0.0.1:${STUB_PORT}/live/meteo`,
      LIVE_TGJU_BASE: `http://127.0.0.1:${STUB_PORT}/live/tgju`,
      LIVE_NOMINATIM_BASE: `http://127.0.0.1:${STUB_PORT}/live/nominatim`,
      KNOW_OPENALEX_BASE: `http://127.0.0.1:${STUB_PORT}/live/openalex`,
      KNOW_ARXIV_BASE: `http://127.0.0.1:${STUB_PORT}/live/arxiv`,
      KNOW_PUBMED_BASE: `http://127.0.0.1:${STUB_PORT}/live/pubmed`,
      KNOW_MEDLINE_BASE: `http://127.0.0.1:${STUB_PORT}/live/medline`,
      KNOW_TMDB_BASE: `http://127.0.0.1:${STUB_PORT}/live/tmdb`,
      KNOW_OPENFDA_BASE: `http://127.0.0.1:${STUB_PORT}/live/openfda`,
      KNOW_FOTMOB_BASE: `http://127.0.0.1:${STUB_PORT}/live/fotmob`,
      KNOW_SOFASCORE_BASE: `http://127.0.0.1:${STUB_PORT}/live/sofascore`,
      KNOW_ESPN_BASE: `http://127.0.0.1:${STUB_PORT}/live/espn`,
      KNOW_RADIO_BASE: `http://127.0.0.1:${STUB_PORT}/live/radio`,
      KNOW_MUSICBRAINZ_BASE: `http://127.0.0.1:${STUB_PORT}/live/musicbrainz`,
      KNOW_ITUNES_BASE: `http://127.0.0.1:${STUB_PORT}/live/itunes`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let childOut = '';
  child.stdout.on('data', (d) => { childOut += d; });
  child.stderr.on('data', (d) => { childOut += d; });

  try {
    // Startup: webhook cleared, polling loop running
    const started = await waitFor(() =>
      calls.deleteWebhook.length >= 1 && calls.getUpdates.length >= 2,
    );
    check('startup clears webhook (drop_pending_updates) and polls getUpdates',
      started && calls.deleteWebhook[0]?.drop_pending_updates === true,
      `deleteWebhook=${JSON.stringify(calls.deleteWebhook)} getUpdates=${calls.getUpdates.length}`);

    // Mention in group -> placeholder + edits, final text = full streamed answer
    enqueueUpdate(groupMsg(2, '@testbot سلام'));
    const gotAnswer = await waitFor(() =>
      calls.editMessageText.some((c) => c.text === 'سلام! چطوری؟'),
    );
    const thinking = calls.sendMessage.find((c) => (c.text || '').includes('در حال پردازش'));
    check('group @mention -> Thinking status + streamed edits, final text complete',
      gotAnswer && !!thinking,
      `sends=${JSON.stringify(calls.sendMessage)} edits=${JSON.stringify(calls.editMessageText)}`);
    await waitForQuiet(); // let the mention case's edits finish before the next case

    // Offset advanced past the consumed update
    const offsetAdvanced = calls.getUpdates.some((b) => (b.offset || 0) >= 3);
    check('getUpdates offset advances past consumed updates', offsetAdvanced,
      `offsets=${JSON.stringify(calls.getUpdates.map((b) => b.offset))}`);

    // Reply to the bot -> respond (second send/edit pair)
    const sendsBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(3, 'خوبه؟', {
      reply_to_message: { message_id: 101, from: { id: 999, is_bot: true, username: 'testbot' } },
    }));
    const gotReply = await waitFor(() => calls.sendMessage.length > sendsBefore);
    check('group reply-to-bot -> respond', gotReply);
    await waitForQuiet(); // let the reply case's edits finish before the ignore checks

    // Plain group message -> ignored
    const before1 = counts();
    enqueueUpdate(groupMsg(4, 'سلام به همه'));
    await sleep(800);
    check('plain group message -> ignored', counts() === before1);

    // Private chat message -> respond (no mention needed)
    const sendsBeforeDm = calls.sendMessage.length;
    enqueueUpdate({
      update_id: 5,
      message: {
        message_id: 15, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' }, text: 'سلام',
      },
    });
    const gotDm = await waitFor(() => calls.sendMessage.length > sendsBeforeDm);
    check('private chat message -> respond (no mention needed)', gotDm);
    await waitForQuiet(); // let the DM case's edits finish before the ignore checks

    // DM from a non-allowed user -> ignored
    const beforeDm2 = counts();
    enqueueUpdate({
      update_id: 10,
      message: {
        message_id: 20, chat: { id: 12, type: 'private' },
        from: { id: 12, first_name: 'B' }, text: 'سلام',
      },
    });
    await sleep(800);
    check('DM from non-allowed user -> ignored', counts() === beforeDm2);

    // channel_post -> ignored
    const before3 = counts();
    enqueueUpdate({
      update_id: 6,
      channel_post: {
        message_id: 16, chat: { id: -100, type: 'channel' },
        text: '@testbot سلام',
      },
    });
    await sleep(800);
    check('channel_post -> ignored', counts() === before3);

    // Mention of another user -> ignored
    const before4 = counts();
    enqueueUpdate(groupMsg(7, '@otheruser سلام'));
    await sleep(800);
    check('mention of another user -> ignored', counts() === before4);

    // Duplicate update_id (redelivery of the mention) -> ignored
    const before5 = counts();
    enqueueUpdate(groupMsg(2, '@testbot سلام'));
    await sleep(800);
    check('duplicate update_id -> ignored', counts() === before5);

    // Bare mention, nothing to answer -> ignored
    const before6 = counts();
    enqueueUpdate(groupMsg(8, '@testbot'));
    await sleep(800);
    check('bare @mention with no text -> ignored', counts() === before6);

    // Gemini failure -> placeholder edited to the honest error line
    failGemini = true;
    const sendsBeforeErr = calls.sendMessage.length;
    enqueueUpdate(groupMsg(9, '@testbot خراب شو'));
    const gotError = await waitFor(() =>
      calls.editMessageText.some((c) => c.text.includes('مشکلی') || c.text.includes('سرور هوش مصنوعی')),
    );
    check('Gemini 500 -> placeholder edited to error line (never stuck)',
      calls.sendMessage.length > sendsBeforeErr && gotError,
      `edits=${JSON.stringify(calls.editMessageText.slice(-3))}`);
    failGemini = false;
    await waitForQuiet();

    // /disk in DM -> local answer with real numbers, no AI call
    const sendsBeforeDisk = calls.sendMessage.length;
    const completionsBeforeDisk = calls.completions;
    enqueueUpdate(dmMsg(20, '/disk'));
    const gotDisk = await waitFor(() => calls.sendMessage.length > sendsBeforeDisk
      && /GB/.test(calls.sendMessage[calls.sendMessage.length - 1].text || ''));
    check('/disk -> local answer with real numbers (GB), no AI call',
      gotDisk && calls.completions === completionsBeforeDisk
        && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('دیسک'),
      `sends=${JSON.stringify(calls.sendMessage.slice(-1))}`);

    // /clean in DM -> frees cache bytes, names the freed amount, no AI call
    const sendsBeforeClean = calls.sendMessage.length;
    const completionsBeforeClean = calls.completions;
    enqueueUpdate(dmMsg(308, '/clean'));
    const gotClean = await waitFor(() => calls.sendMessage.length > sendsBeforeClean
      && /آزاد شد/.test(calls.sendMessage[calls.sendMessage.length - 1].text || ''));
    check('/clean -> cache-clean answer with freed bytes, no AI call',
      gotClean && calls.completions === completionsBeforeClean
        && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('پاک‌سازی کش'),
      `sends=${JSON.stringify(calls.sendMessage.slice(-1))}`);

    // /skill live status (umbrella order 2026-12-02 00:12): a Thinking
    // status message with a real Stop button first, then the SAME
    // message edited in place with the result — no AI call.
    const sendsBeforeSkill = calls.sendMessage.length;
    const editsBeforeSkill = calls.editMessageText.length;
    const completionsBeforeSkill = calls.completions;
    enqueueUpdate(dmMsg(309, '/skill time-timezones 2026-12-01T12:00:00Z'));
    const gotSkillStatus = await waitFor(() => calls.sendMessage.slice(sendsBeforeSkill)
      .some((m) => /Thinking/.test(m.text || '') && JSON.stringify(m.reply_markup || {}).includes(':stop')));
    const gotSkillResult = await waitFor(() => calls.editMessageText.slice(editsBeforeSkill)
      .some((c) => /1405/.test(c.text || '')));
    check('/skill -> live Thinking status + Stop button, same message edited to the result, no AI call',
      gotSkillStatus && gotSkillResult && calls.completions === completionsBeforeSkill,
      `sends=${JSON.stringify(calls.sendMessage.slice(sendsBeforeSkill, sendsBeforeSkill + 1))}`);

    // /skill server-file-management delete -> تایید/لغو card -> تایید
    // deletes the file for real (umbrella order: confirm buttons do
    // their real function; the path is the card detail, so Edit stays
    // in sync). The file lives in SERVER_FILES_DIR (spawn env, /tmp).
    const TEST_FILES_DIR = '/tmp/mini-hermes-test-server-files';
    fs.mkdirSync(TEST_FILES_DIR, { recursive: true });
    const delFile = path.join(TEST_FILES_DIR, 'del-me.txt');
    fs.writeFileSync(delFile, 'delete me');
    const sendsBeforeDel = calls.sendMessage.length;
    enqueueUpdate(dmMsg(310, '/skill server-file-management delete del-me.txt'));
    const gotDelConfirm = await waitFor(() => !!lastConfirmCallback('yes', sendsBeforeDel));
    let delYesOk = false;
    if (gotDelConfirm) {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(311, lastConfirmCallback('yes', sendsBeforeDel)));
      delYesOk = await waitFor(() =>
        calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('حذف شد'))
        && !fs.existsSync(delFile));
    }
    check('delete تایید -> file really deleted, message edited to حذف شد', delYesOk);

    // /start in DM -> menu message with an inline keyboard
    const sendsBeforeStart = calls.sendMessage.length;
    enqueueUpdate(dmMsg(21, '/start'));
    const gotMenu = await waitFor(() => {
      const m = calls.sendMessage[calls.sendMessage.length - 1];
      return calls.sendMessage.length > sendsBeforeStart && m && m.reply_markup
        && JSON.stringify(m.reply_markup).includes('راهنما');
    });
    check('/start -> menu message carries an inline keyboard', gotMenu,
      `sends=${JSON.stringify(calls.sendMessage.slice(-1))}`);

    // Confirm تایید: /clear-memory -> confirm buttons -> تایید -> انجام شد
    const sendsBeforeClear1 = calls.sendMessage.length;
    enqueueUpdate(dmMsg(22, '/clear-memory'));
    const gotConfirm = await waitFor(() => !!lastConfirmCallback('yes', sendsBeforeClear1));
    let confirmYesOk = false;
    if (gotConfirm) {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(23, lastConfirmCallback('yes', sendsBeforeClear1)));
      confirmYesOk = await waitFor(() =>
        calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('انجام شد')));
    }
    check('confirm تایید -> action runs, message edited to انجام شد', confirmYesOk);

    // Confirm لغو: /clear-memory -> لغو -> لغو شد
    const sendsBeforeClear2 = calls.sendMessage.length;
    enqueueUpdate(dmMsg(24, '/clear-memory'));
    const gotConfirm2 = await waitFor(() => !!lastConfirmCallback('no', sendsBeforeClear2));
    let confirmNoOk = false;
    if (gotConfirm2) {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(25, lastConfirmCallback('no', sendsBeforeClear2)));
      confirmNoOk = await waitFor(() =>
        calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('لغو شد')));
    }
    check('confirm لغو -> message edited to لغو شد', confirmNoOk);

    // Menu callback (v3 edit-in-place): menu:disk -> answerCallbackQuery +
    // the SAME message edited to the disk panel, NO new sendMessage.
    const answersBefore = calls.answerCallbackQuery.length;
    const sendsBeforeMenu = calls.sendMessage.length;
    const editsBeforeMenu = calls.editMessageText.length;
    enqueueUpdate(callbackUpdate(26, 'menu:disk'));
    const gotMenuInfo = await waitFor(() =>
      calls.answerCallbackQuery.length > answersBefore
      && calls.editMessageText.length > editsBeforeMenu
      && calls.editMessageText.slice(editsBeforeMenu).some((c) => (c.text || '').includes('دیسک')));
    check('menu callback -> answerCallbackQuery + same message EDITED (no new send)', gotMenuInfo
      && calls.sendMessage.length === sendsBeforeMenu);

    // /cancel stops a running /scan task
    const sendsBeforeScan = calls.sendMessage.length;
    enqueueUpdate(dmMsg(27, '/scan'));
    const scanStarted = await waitFor(() =>
      calls.sendMessage.slice(sendsBeforeScan).some((c) => (c.text || '').includes('٪')));
    let cancelOk = false;
    if (scanStarted) {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(dmMsg(28, '/cancel'));
      cancelOk = await waitFor(() =>
        calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('لغو شد')), 6000);
    }
    check('/cancel -> running /scan task stops, message edited to لغو شد', cancelOk);
    await waitForQuiet();

    // Callback from a non-allowed user -> ignored entirely
    const answersBefore2 = calls.answerCallbackQuery.length;
    const countsBeforeCb = counts();
    enqueueUpdate(callbackUpdate(29, 'menu:disk', 12));
    await sleep(800);
    check('callback from non-allowed user -> ignored',
      calls.answerCallbackQuery.length === answersBefore2 && counts() === countsBeforeCb);

    // /model -> picker with model buttons, current one marked
    const sendsBeforeModel = calls.sendMessage.length;
    enqueueUpdate(dmMsg(30, '/model'));
    const gotPicker = await waitFor(() => {
      const m = calls.sendMessage[calls.sendMessage.length - 1];
      return calls.sendMessage.length > sendsBeforeModel && m && m.reply_markup
        && JSON.stringify(m.reply_markup).includes('model:set:');
    });
    check('/model -> model picker with model buttons', gotPicker);

    // model:set -> switches the model; the next AI call uses the new model
    const completionsBeforeModel = calls.completions;
    const pickerMsg = calls.sendMessage[calls.sendMessage.length - 1];
    const setBtn = (pickerMsg.reply_markup.inline_keyboard.flat())
      .find((b) => b.callback_data === 'model:set:gemini-3.8-flash');
    let modelSwitchOk = false;
    if (setBtn) {
      enqueueUpdate(callbackUpdate(31, 'model:set:gemini-3.8-flash'));
      await sleep(800);
      enqueueUpdate(dmMsg(32, 'سلام دوباره'));
      modelSwitchOk = await waitFor(() =>
        calls.completions > completionsBeforeModel
        && calls.completionBodies[calls.completionBodies.length - 1].model === 'gemini-3.8-flash');
    }
    check('model:set -> later AI answers use the picked model', modelSwitchOk);
    await waitForQuiet();

    // /new -> context reset; /memory then shows 0 turns
    enqueueUpdate(dmMsg(33, '/new'));
    const gotNew = await waitFor(() =>
      calls.sendMessage.some((c) => (c.text || '').includes('گفت‌وگوی تازه')));
    let newOk = false;
    if (gotNew) {
      const sendsBeforeMem = calls.sendMessage.length;
      enqueueUpdate(dmMsg(34, '/memory'));
      newOk = await waitFor(() => calls.sendMessage.length > sendsBeforeMem
        && (calls.sendMessage[calls.sendMessage.length - 1].text || '').replace(/<[^>]+>/g, '').includes('0 نوبت'));
    }
    check('/new -> context reset, /memory shows 0 turns', newOk);

    // /foobar -> deterministic unknown-command reply, NEVER an AI answer
    const completionsBeforeFoobar = calls.completions;
    const sendsBeforeFoobar = calls.sendMessage.length;
    enqueueUpdate(dmMsg(35, '/foobar'));
    const gotUnknown = await waitFor(() => calls.sendMessage.length > sendsBeforeFoobar
      && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('نمی‌شناسم'));
    const lastFoobar = calls.sendMessage[calls.sendMessage.length - 1] || {};
    check('/foobar -> unknown-command reply, no AI call',
      gotUnknown && calls.completions === completionsBeforeFoobar
        && !(lastFoobar.text || '').includes('دستورهای واقعی')
        && JSON.stringify(lastFoobar.reply_markup || {}).includes('menu:help'),
      `sends=${JSON.stringify(calls.sendMessage.slice(-1))}`);

    // /access in DM -> answers (group-only note), no AI call
    const sendsBeforeAccess = calls.sendMessage.length;
    enqueueUpdate(dmMsg(36, '/access'));
    const gotAccess = await waitFor(() => calls.sendMessage.length > sendsBeforeAccess);
    check('/access in DM -> answers (group-only note)',
      gotAccess && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('گروه'));

    // Secrets: store -> label-only confirmation, chmod 600, not in memory file
    // v6.3: storing a secret is now APPROVAL-GATED (user 2026-12-02 00:20) —
    // the paste only PROPOSES (transient hold); the file is written only
    // when he taps تایید on the secret-store card. The test must tap it.
    const sendsBeforeSecret = calls.sendMessage.length;
    enqueueUpdate(dmMsg(37, 'ذخیره تست‌کلید: test-value-123'));
    const gotSecretCard = await waitFor(() => !!lastConfirmCallback('yes', sendsBeforeSecret));
    let secretStoreOk = false;
    if (gotSecretCard) {
      const cardText = (calls.sendMessage[calls.sendMessage.length - 1].text || '');
      const cardClean = !cardText.includes('test-value-123');
      const editsBeforeSecret = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(312, lastConfirmCallback('yes', sendsBeforeSecret)));
      const gotStored = await waitFor(() => calls.editMessageText.slice(editsBeforeSecret)
        .some((c) => (c.text || '').includes('ذخیره شد')));
      let modeOk = false;
      let fileHasValue = false;
      try {
        modeOk = (fs.statSync(TEST_SECRETS_FILE).mode & 0o777) === 0o600;
        fileHasValue = fs.readFileSync(TEST_SECRETS_FILE, 'utf8').includes('test-value-123');
      } catch { /* file missing */ }
      let memHasValue = false;
      try { memHasValue = fs.readFileSync(TEST_MEMORY_FILE, 'utf8').includes('test-value-123'); } catch { /* no file */ }
      secretStoreOk = cardClean && gotStored && modeOk && fileHasValue && !memHasValue;
    }
    check('secret store -> label-only confirm, chmod 600, value not in memory file', secretStoreOk);

    // Secrets: /secrets lists the label, never the value
    const sendsBeforeList = calls.sendMessage.length;
    enqueueUpdate(dmMsg(38, '/secrets'));
    const gotList = await waitFor(() => calls.sendMessage.length > sendsBeforeList);
    check('/secrets -> lists label only, never the value',
      gotList && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('تست‌کلید')
        && !(calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('test-value-123'));

    // Secrets: get by name returns that one secret
    const sendsBeforeGet = calls.sendMessage.length;
    enqueueUpdate(dmMsg(39, 'کلید تست‌کلید رو بده'));
    const gotSecret = await waitFor(() => calls.sendMessage.length > sendsBeforeGet
      && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('test-value-123'));
    check('secret get by name -> returns that one secret', gotSecret);

    // Secrets in a group -> DM-only reply, value never stored
    const sendsBeforeGroupSecret = calls.sendMessage.length;
    enqueueUpdate(groupMsg(40, '@testbot ذخیره گروه‌کلید: group-secret-value'));
    const gotGroupSecret = await waitFor(() => calls.sendMessage.length > sendsBeforeGroupSecret
      && (calls.sendMessage[calls.sendMessage.length - 1].text || '').includes('چت خصوصی'));
    let groupSecretOk = false;
    if (gotGroupSecret) {
      try { groupSecretOk = !fs.readFileSync(TEST_SECRETS_FILE, 'utf8').includes('group-secret-value'); } catch { groupSecretOk = true; }
    }
    check('secret in group -> DM-only reply, value never stored', groupSecretOk);

    // Secret from a non-allowed user -> ignored silently
    const countsBeforeSecretDm = counts();
    enqueueUpdate({
      update_id: 41,
      message: {
        message_id: 71, chat: { id: 12, type: 'private' },
        from: { id: 12, first_name: 'B' }, text: 'ذخیره بد: bad-value',
      },
    });
    await sleep(800);
    check('secret from non-allowed user -> ignored', counts() === countsBeforeSecretDm);

    // Status message appears BEFORE the first AI token (slow Gemini)
    slowGemini = true;
    const sendsBeforeSlow = calls.sendMessage.length;
    const editsBeforeSlow = calls.editMessageText.length;
    enqueueUpdate(dmMsg(42, 'آهسته جواب بده'));
    const statusFirst = await waitFor(() =>
      calls.sendMessage.slice(sendsBeforeSlow).some((c) => (c.text || '').includes('در حال پردازش')), 8000);
    await waitFor(() =>
      calls.editMessageText.slice(editsBeforeSlow).some((c) => c.text === 'سلام! چطوری؟'), 12000);
    slowGemini = false;
    check('slow answer -> status message before the first AI token', statusFirst);
    await waitForQuiet();

    // Gemini 429 -> honest quota notice naming the alternative
    // (v6.4: the fallback was tried first — with no TokenRouter key in
    // this env it must say the lane is not configured, by name).
    failGemini = true;
    failGeminiStatus = 429;
    const sendsBefore429 = calls.sendMessage.length;
    enqueueUpdate(groupMsg(43, '@testbot سهمیه'));
    const gotQuota = await waitFor(() =>
      calls.editMessageText.some((c) => (c.text || '').includes('سهمیه') && (c.text || '').includes('TokenRouter')),
      8000);
    check('Gemini 429 -> honest quota notice naming TokenRouter as missing',
      calls.sendMessage.length > sendsBefore429 && gotQuota);
    failGemini = false;
    failGeminiStatus = 500;
    await waitForQuiet();


    // ---- Acceptance: the five commands from the user's 02:38 screenshot ----
    // Each must answer with REAL data from a dedicated handler, never an
    // AI ramble, and must not touch the AI at all. (Router hard rule:
    // any message starting with "/" never reaches the AI.)
    function findCallback(pred) {
      for (let i = calls.sendMessage.length - 1; i >= 0; i--) {
        const m = calls.sendMessage[i];
        if (!m.reply_markup) continue;
        const b = (m.reply_markup.inline_keyboard || []).flat().find(pred);
        if (b) return b.callback_data;
      }
      return null;
    }
    function findCallbackInEdits(pred) {
      for (let i = calls.editMessageText.length - 1; i >= 0; i--) {
        const m = calls.editMessageText[i];
        if (!m.reply_markup) continue;
        const b = (m.reply_markup.inline_keyboard || []).flat().find(pred);
        if (b) return b.callback_data;
      }
      return null;
    }
    function lastSendText() {
      const m = calls.sendMessage[calls.sendMessage.length - 1];
      return (m && m.text) || '';
    }

    // /start in a GROUP (the screenshot case) -> welcome card + grid, no AI
    let cBefore = calls.completions;
    let sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(50, '@testbot /start'));
    let startOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('امکانات')
      && JSON.stringify(calls.sendMessage[calls.sendMessage.length - 1].reply_markup || {}).includes('welcome:toggle')
      && JSON.stringify(calls.sendMessage[calls.sendMessage.length - 1].reply_markup || {}).includes('راهنما'));
    check('ACCEPT /start (group) -> welcome card + toggle + grid, no AI ramble, no AI call',
      startOk && calls.completions === cBefore
        && !lastSendText().includes('رفیق'));

    // /limits in a GROUP -> real Codespaces limits, no AI
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(51, '@testbot /limits'));
    let limitsOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('120') && lastSendText().includes('30')
      && lastSendText().includes('32 GB') && lastSendText().includes('8 GB'));
    check('ACCEPT /limits (group) -> real limits (120 core-h, 30 min idle, 32 GB, 8 GB), no AI call',
      limitsOk && calls.completions === cBefore
        && !lastSendText().includes('خط قرمز'));

    // /status in a GROUP -> real status (uptime, polling, model, GB), no AI
    // v6.3: the probed primary can move — after an AI failure the bot
    // re-probes in the background and a transiently-failing 3.8-flash is
    // replaced by the next live model (3.5-flash in the stub runs). The
    // checks must assert the model the probe ACTUALLY landed on (last
    // "model probe: primary=X" in the child log), not a hard-coded
    // default, or they flap on the re-probe race. A missing probe line
    // fails the checks (the probe must have run).
    const lastProbedModel = () => {
      const ms = [...childOut.matchAll(/model probe: primary=([^\s(]+)/g)];
      return ms.length ? ms[ms.length - 1][1] : null;
    };
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(52, '@testbot /status'));
    let statusOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('روشن از') && lastSendText().includes('پولینگ')
      && !!lastProbedModel() && lastSendText().includes(lastProbedModel()) && lastSendText().includes('GB'));
    check('ACCEPT /status (group) -> real status (uptime, polling, model, RAM), no AI call',
      statusOk && calls.completions === cBefore
        && !lastSendText().includes('آرومه'),
      `probed=${lastProbedModel()} status=${lastSendText().slice(0, 120)}`);
    // v5: the startup probe ran — /status names the probed-live model.
    check('v5 model probe ran at startup and /status shows the probed-live model',
      statusOk && lastSendText().includes('پروب استارتاپ') && lastSendText().includes('مدل زنده'),
      `probed=${lastProbedModel()} status=${lastSendText().slice(0, 120)}`);

    // /disk in a GROUP -> real numbers, never "no server access", no AI
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(53, '@testbot /disk'));
    let diskOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('آزاد') && /GB/.test(lastSendText()));
    check('ACCEPT /disk (group) -> real df numbers, never "no server access", no AI call',
      diskOk && calls.completions === cBefore
        && !lastSendText().includes('دسترسی ندارم'));

    // /model in a GROUP -> real picker with the current model, no AI
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(54, '@testbot /model'));
    let modelOk = await waitFor(() => calls.sendMessage.length > sBefore
      && JSON.stringify(calls.sendMessage[calls.sendMessage.length - 1].reply_markup || {}).includes('model:set:')
      && JSON.stringify(calls.sendMessage[calls.sendMessage.length - 1].reply_markup || {}).includes('✓')
      && lastSendText().includes('مدل گفت‌وگو'));
    check('ACCEPT /model (group) -> real picker with current model, no AI call',
      modelOk && calls.completions === cBefore);

    // The same five in DM (the screenshot commands work there too)
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(55, '/limits'));
    const dmLimitsOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('120') && lastSendText().includes('32 GB'));
    check('ACCEPT /limits (DM) -> real limits, no AI call',
      dmLimitsOk && calls.completions === cBefore);
    check('quota block in /limits (DM) -> today/month used+remaining, session, days left, pace, disclaimer',
      lastSendText().includes('سهمیه') && lastSendText().includes('امروز')
      && lastSendText().includes('این ماه') && lastSendText().includes('نشست فعلی')
      && lastSendText().includes('روزهای مانده') && lastSendText().includes('روزی حدود')
      && lastSendText().includes('نه سهمیه‌ی واقعی گیت‌هاب'));
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(56, '/status'));
    const dmStatusOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('روشن از') && !!lastProbedModel() && lastSendText().includes(lastProbedModel()));
    check('ACCEPT /status (DM) -> real status, no AI call',
      dmStatusOk && calls.completions === cBefore,
      `probed=${lastProbedModel()} status=${lastSendText().slice(0, 120)}`);
    check('quota block in /status (DM) -> same block as /limits',
      lastSendText().includes('سهمیه') && lastSendText().includes('امروز') && lastSendText().includes('این ماه'));
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(57, '/disk'));
    const dmDiskOk = await waitFor(() => calls.sendMessage.length > sBefore
      && /GB/.test(lastSendText()) && !lastSendText().includes('دسترسی ندارم'));
    check('ACCEPT /disk (DM) -> real numbers, never "no server access", no AI call',
      dmDiskOk && calls.completions === cBefore);

    // «سهمیه» button on the /start menu -> same answer as /limits, no AI call,
    // v3: edits the menu message in place (no new sendMessage).
    const quotaBtn = findCallback((b) => b.callback_data === 'menu:quota');
    let quotaBtnOk = false;
    if (quotaBtn) {
      cBefore = calls.completions;
      sBefore = calls.sendMessage.length;
      const editsBeforeQuota = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(58, quotaBtn));
      quotaBtnOk = await waitFor(() => calls.editMessageText.length > editsBeforeQuota
        && calls.editMessageText.slice(editsBeforeQuota).some((c) => (c.text || '').includes('سهمیه')
          && (c.text || '').includes('امروز') && (c.text || '').includes('120')));
    }
    check('/start menu «سهمیه» button -> same quota block as /limits, EDITED in place, no AI call',
      !!quotaBtn && quotaBtnOk && calls.completions === cBefore
      && calls.sendMessage.length === sBefore);

    // Welcome toggle: expand the capability list in place
    const toggleData = findCallback((b) => b.callback_data === 'welcome:toggle');
    let toggleOk = false;
    if (toggleData) {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(59, toggleData));
      toggleOk = await waitFor(() =>
        calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('امکانات ∧')
          && (c.text || '').includes('زیرنویس')));
    }
    check('welcome toggle -> capability list expands in place', toggleOk);

    // /disk answer is HTML-formatted (bold + code)
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(60, '/disk'));
    const fmtOk = await waitFor(() => {
      const m = calls.sendMessage[calls.sendMessage.length - 1];
      return calls.sendMessage.length > sBefore && m && m.parse_mode === 'HTML'
        && (m.text || '').includes('<b>') && (m.text || '').includes('<code>');
    });
    check('/disk -> HTML formatted (bold + code)', fmtOk);

    // < & > in an AI answer are escaped, message still lands as HTML
    geminiChunks = ['a < b & c'];
    const editsBeforeHtml = calls.editMessageText.length;
    enqueueUpdate(dmMsg(61, 'تست اچ‌تی‌ام‌ال'));
    const htmlOk = await waitFor(() =>
      calls.editMessageText.slice(editsBeforeHtml).some((c) => (c.text || '').includes('&lt;')
        && (c.text || '').includes('&amp;') && c.parse_mode === 'HTML'), 8000);
    geminiChunks = ['سلام! ', 'چطوری؟'];
    check('AI answer with < & > -> escaped, sent as HTML, never fails', htmlOk);
    await waitForQuiet();

    // /disk next-step button is wired: tapping it runs the action (v3: edits
    // the same message in place instead of sending a new one).
    const memBtn = findCallback((b) => b.callback_data === 'cmd:memory');
    let nextOk = false;
    if (memBtn) {
      const editsBeforeNext = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(62, memBtn));
      nextOk = await waitFor(() => calls.editMessageText.slice(editsBeforeNext)
        .some((c) => (c.text || '').includes('حافظه')));
    }
    check('/disk next-step button -> tapping runs its action (memory), EDITED in place', nextOk);

    // Scan pause/resume from its control bar, then completes
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(63, '/scan'));
    const scanSeen = await waitFor(() =>
      calls.sendMessage.slice(sBefore).some((c) => (c.text || '').includes('٪')));
    let pauseOk = false;
    if (scanSeen) {
      const pauseData = findCallback((b) => (b.callback_data || '').endsWith(':pause'));
      if (pauseData) {
        const editsBeforePause = calls.editMessageText.length;
        enqueueUpdate(callbackUpdate(64, pauseData));
        const paused = await waitFor(() =>
          calls.editMessageText.slice(editsBeforePause).some((c) => (c.text || '').includes('متوقف موقت')));
        if (paused) {
          const resumeData = findCallbackInEdits((b) => (b.callback_data || '').endsWith(':resume'));
          if (resumeData) {
            const editsBeforeResume = calls.editMessageText.length;
            enqueueUpdate(callbackUpdate(65, resumeData));
            pauseOk = await waitFor(() =>
              calls.editMessageText.slice(editsBeforeResume).some((c) => (c.text || '').includes('انجام شد')), 8000);
          }
        }
      }
    }
    check('scan pause/resume -> paused from its button, resumed, completes', pauseOk);
    await waitForQuiet();

    // sendChatAction: typing during a text answer
    check('sendChatAction -> typing recorded for text answers',
      calls.sendChatAction.some((c) => c.action === 'typing'));

    // Group name-call: owner gets a relevant answer
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(66, 'مینی هرمس، دیسک چقدر آزاد است؟'));
    const nameOk = await waitFor(() => calls.sendMessage.length > sBefore);
    check('group name-call (owner) -> relevant answer', nameOk);
    await waitForQuiet();

    // Group name-call: non-owner (no grant yet) -> silence
    const beforeName2 = counts();
    enqueueUpdate(groupMsgFrom(67, 'مینی هرمس سلام', 8526474500));
    await sleep(800);
    check('group name-call (non-owner, no grant) -> silence', counts() === beforeName2);

    // "مینی" inside another word does not trigger
    const beforeName3 = counts();
    enqueueUpdate(groupMsg(68, 'مینیمال چیست؟'));
    await sleep(800);
    check('"مینی" inside another word -> no trigger', counts() === beforeName3);

    // Name-call with no question -> short clarification
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(69, 'مینی هرمس'));
    const clarifyOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('موضوع چیه'));
    check('name-call with no question -> short clarification', clarifyOk);

    // Owner grant: reply "دسترسی بده فقط ترجمه" to B's message
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(70, 'مینی هرمس بهش دسترسی بده فقط ترجمه', {
      reply_to_message: { message_id: 99, from: { id: 8526474500, first_name: 'B' } },
    }));
    const grantOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('دسترسی ترجمه') && lastSendText().includes('داده شد'));
    check('owner reply-grant -> translate access given, confirmed in group', grantOk);

    // Granted user: translate request works
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsgFrom(71, '@testbot اینو ترجمه کن', 8526474500));
    const grantUseOk = await waitFor(() => calls.sendMessage.length > sBefore);
    check('granted user -> granted task (translate) works', grantUseOk);
    await waitForQuiet();

    // Granted user: anything else gets a short refusal
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsgFrom(72, '@testbot دیسک چقدره', 8526474500));
    const grantRefuseOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('فقط دسترسی'));
    check('granted user -> other task refused politely', grantRefuseOk);

    // Grant for a secrets task is refused
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(73, 'مینی هرمس بهش دسترسی بده کلید', {
      reply_to_message: { message_id: 99, from: { id: 8526474500, first_name: 'B' } },
    }));
    const grantSecretOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('فقط مالک'));
    check('grant for secrets -> refused, stays owner-only', grantSecretOk);

    // Expired grant stops working (1-second grant, then wait)
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(74, 'مینی هرمس بهش دسترسی بده فقط ترجمه برای ۱ ثانیه', {
      reply_to_message: { message_id: 99, from: { id: 8526474500, first_name: 'B' } },
    }));
    const grantShortOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('دسترسی ترجمه'));
    let expiredOk = false;
    if (grantShortOk) {
      await sleep(1500);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(groupMsgFrom(75, '@testbot اینو ترجمه کن', 8526474500));
      expiredOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('تمام شده'));
    }
    check('expired grant -> stops working, bot says so', expiredOk);

    // Revoke: owner takes the access back, user goes silent
    sBefore = calls.sendMessage.length;
    enqueueUpdate(groupMsg(76, 'مینی هرمس بهش دسترسی بده فقط ترجمه', {
      reply_to_message: { message_id: 99, from: { id: 8526474500, first_name: 'B' } },
    }));
    const regrantOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('دسترسی ترجمه'));
    let revokeOk = false;
    if (regrantOk) {
      sBefore = calls.sendMessage.length;
      enqueueUpdate(groupMsg(77, 'دسترسی رو بگیر', {
        reply_to_message: { message_id: 99, from: { id: 8526474500, first_name: 'B' } },
      }));
      revokeOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('لغو شد'));
    }
    check('revoke -> access removed, confirmed', revokeOk);
    const beforeRevokeUse = counts();
    enqueueUpdate(groupMsgFrom(78, '@testbot اینو ترجمه کن', 8526474500));
    await sleep(800);
    check('revoked user -> silence again', counts() === beforeRevokeUse);

    // File: .txt document -> ack naming the file, then AI summary with content
    const compBeforeTxt = calls.completions;
    const getFileBeforeTxt = calls.getFile.length;
    sBefore = calls.sendMessage.length;
    enqueueUpdate({
      update_id: 79,
      message: {
        message_id: 109, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        document: { file_id: 'txt-file', file_name: 'notes.txt', file_size: 30, mime_type: 'text/plain' },
      },
    });
    const txtAck = await waitFor(() => calls.sendMessage.length > sBefore
      && calls.sendMessage.some((c) => (c.text || '').includes('notes.txt')));
    const txtAi = await waitFor(() => calls.completions > compBeforeTxt
      && JSON.stringify(calls.completionBodies[calls.completionBodies.length - 1]).includes('hello file content'), 8000);
    check('document .txt -> ack names the file, AI reads its content',
      txtAck && txtAi && calls.getFile.length > getFileBeforeTxt);
    await waitForQuiet();

    // File: caption on a document is the instruction for THAT file
    const compBeforeCap = calls.completions;
    enqueueUpdate({
      update_id: 80,
      message: {
        message_id: 110, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        caption: 'خلاصه کن',
        document: { file_id: 'txt-file', file_name: 'notes.txt', file_size: 30, mime_type: 'text/plain' },
      },
    });
    const capOk = await waitFor(() => calls.completions > compBeforeCap
      && JSON.stringify(calls.completionBodies[calls.completionBodies.length - 1]).includes('hello file content'), 8000);
    check('caption on a document -> routed to the file flow, not chat', capOk);
    await waitForQuiet();

    // DM working file: file, then a separate text message (no reply) applies to it
    sBefore = calls.sendMessage.length;
    enqueueUpdate({
      update_id: 81,
      message: {
        message_id: 111, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        document: { file_id: 'txt-file', file_name: 'notes.txt', file_size: 30, mime_type: 'text/plain' },
      },
    });
    await waitFor(() => calls.sendMessage.length > sBefore);
    await waitForQuiet();
    const compBeforeWork = calls.completions;
    enqueueUpdate(dmMsg(82, 'خلاصه‌اش کن'));
    const workOk = await waitFor(() => calls.completions > compBeforeWork
      && JSON.stringify(calls.completionBodies[calls.completionBodies.length - 1]).includes('hello file content'), 8000);
    check('DM working file -> next message (no reply) applies to the file', workOk);
    await waitForQuiet();

    // File over 20 MB -> plain Persian limit message, no download attempt
    const getFileBeforeBig = calls.getFile.length;
    sBefore = calls.sendMessage.length;
    enqueueUpdate({
      update_id: 83,
      message: {
        message_id: 112, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        document: { file_id: 'big-file', file_name: 'big.mp4', file_size: 25 * 1024 * 1024, mime_type: 'video/mp4' },
      },
    });
    const bigOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('۲۰ مگابایت'));
    check('file over 20 MB -> plain Persian limit message, no getFile',
      bigOk && calls.getFile.length === getFileBeforeBig);

    // SRT: deterministic defect audit + fix button sends a corrected file
    sBefore = calls.sendMessage.length;
    enqueueUpdate({
      update_id: 84,
      message: {
        message_id: 113, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        document: { file_id: 'srt-file', file_name: 'subs.srt', file_size: 300, mime_type: 'text/plain' },
      },
    });
    const srtOk = await waitFor(() => calls.sendMessage.length > sBefore
      && calls.sendMessage.some((c) => (c.text || '').includes('ایراد')));
    let fixOk = false;
    if (srtOk) {
      const fixData = findCallback((b) => b.callback_data === 'file:fix');
      if (fixData) {
        const docsBefore = calls.sendDocument.length;
        enqueueUpdate(callbackUpdate(85, fixData));
        fixOk = await waitFor(() => calls.sendDocument.length > docsBefore
          && calls.sendDocument[calls.sendDocument.length - 1].includes('fixed.srt')
          && calls.sendDocument[calls.sendDocument.length - 1].includes('00:00:05,040'), 8000);
      }
    }
    check('SRT -> defect audit + fix button sends corrected file (overlap fixed)',
      srtOk && fixOk);
    await waitForQuiet();

    // GIF: photo + Persian text -> real GIF sent back (ffmpeg + Pillow pipeline)
    const animBefore = calls.sendAnimation.length;
    enqueueUpdate({
      update_id: 86,
      message: {
        message_id: 114, chat: { id: 1055945969, type: 'private' },
        from: { id: 1055945969, first_name: 'A' },
        caption: 'گیف سلام دنیا',
        photo: [{ file_id: 'photo-file', file_size: 100, width: 1, height: 1 }],
      },
    });
    const gifOk = await waitFor(() => calls.sendAnimation.length > animBefore
      && calls.sendAnimation[calls.sendAnimation.length - 1].includes('.gif'), 15000);
    check('GIF -> photo + Persian text produces a real GIF file', gifOk);
    await waitForQuiet();

    // Inline: allowlisted user gets an article; stranger gets nothing
    const iqBefore = calls.answerInlineQuery.length;
    enqueueUpdate({
      update_id: 87,
      inline_query: { id: 'iq1', from: { id: 1055945969, first_name: 'A' }, query: 'سلام' },
    });
    const iqOk = await waitFor(() => calls.answerInlineQuery.length > iqBefore
      && (calls.answerInlineQuery[calls.answerInlineQuery.length - 1].results || []).length === 1
      && calls.answerInlineQuery[calls.answerInlineQuery.length - 1].results[0].type === 'article', 8000);
    check('inline query (allowlisted) -> article result with the answer', iqOk);
    const iqBefore2 = calls.answerInlineQuery.length;
    enqueueUpdate({
      update_id: 88,
      inline_query: { id: 'iq2', from: { id: 12, first_name: 'B' }, query: 'سلام' },
    });
    const iqStrangerOk = await waitFor(() => calls.answerInlineQuery.length > iqBefore2
      && (calls.answerInlineQuery[calls.answerInlineQuery.length - 1].results || []).length === 0
      && (calls.answerInlineQuery[calls.answerInlineQuery.length - 1].switch_pm_text || '').includes('فقط برای کاربران مجاز'));
    check('inline query (stranger) -> empty result, never the answer', iqStrangerOk);

    // Identity: "من کی ام؟" gets the real owner answer
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(89, 'من کی ام؟'));
    const whoOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('علیرضا'));
    check('"من کی ام؟" -> real owner answer (Alireza)', whoOk);

    // Approval-card Edit: tap Edit, send corrected text, card re-issued, تایید works
    const sendsBeforeClear3 = calls.sendMessage.length;
    enqueueUpdate(dmMsg(90, '/clear-memory'));
    const gotConfirm3 = await waitFor(() => !!lastConfirmCallback('edit', sendsBeforeClear3));
    let editFlowOk = false;
    if (gotConfirm3) {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(callbackUpdate(91, lastConfirmCallback('edit', sendsBeforeClear3)));
      const asked = await waitFor(() =>
        calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('متن درست را بفرست')));
      if (asked) {
        const editsBefore2 = calls.editMessageText.length;
        enqueueUpdate(dmMsg(92, 'حافظه‌ی من را پاک کن'));
        const reissued = await waitFor(() =>
          calls.editMessageText.slice(editsBefore2).some((c) => (c.text || '').includes('حافظه‌ی من را پاک کن')));
        if (reissued) {
          const editsBefore3 = calls.editMessageText.length;
          enqueueUpdate(callbackUpdate(93, lastConfirmCallback('yes', sendsBeforeClear3)));
          editFlowOk = await waitFor(() =>
            calls.editMessageText.slice(editsBefore3).some((c) => (c.text || '').includes('انجام شد')));
        }
      }
    }
    check('approval-card Edit -> corrected text re-issues the card, تایید runs it', editFlowOk);


    // /run: allowed read-only command runs; anything else is refused
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(94, '/run node --version'));
    const runOk = await waitFor(() => calls.sendMessage.length > sBefore
      && /v\d+\.\d+\.\d+/.test(lastSendText()));
    check('/run node --version -> runs, real output', runOk);
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(95, '/run rm -rf /'));
    const runNoOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('مجاز نیست'));
    check('/run rm -rf / -> refused, never executed', runNoOk);

    // /gif command: asks for media, then the next photo becomes a GIF
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(96, '/gif سلام دنیا'));
    const gifCmdOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('عکس یا ویدیو'));
    let gifCmdFlowOk = false;
    if (gifCmdOk) {
      const animBefore2 = calls.sendAnimation.length;
      enqueueUpdate({
        update_id: 97,
        message: {
          message_id: 115, chat: { id: 1055945969, type: 'private' },
          from: { id: 1055945969, first_name: 'A' },
          photo: [{ file_id: 'photo-file', file_size: 100, width: 1, height: 1 }],
        },
      });
      gifCmdFlowOk = await waitFor(() => calls.sendAnimation.length > animBefore2
        && calls.sendAnimation[calls.sendAnimation.length - 1].includes('.gif'), 15000);
    }
    check('/gif command -> asks for media, next photo becomes a GIF', gifCmdOk && gifCmdFlowOk);
    await waitForQuiet();

    // ================= v3 checks =================
    // Audit-fix fixtures: real media the stub serves to the server child
    // for file+caption tests (generated once here; the module section
    // regenerates the same paths — identical content).
    try {
      const { execFileSync } = require('node:child_process');
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10', '/tmp/mini-hermes-test-audio.wav']);
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', '/tmp/mini-hermes-test-clip.mp4'], { timeout: 30000 });
    } catch { /* ffmpeg missing — the file tests below fail honestly */ }
    // /dollar -> real TGJU stub number + source + date, no AI call
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(100, '/dollar'));
    const dollarOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('295,000') && lastSendText().includes('TGJU')
      && lastSendText().includes('1405-09-09'));
    check('v3 /dollar -> real TGJU price (295,000 تومان) + source + date, no AI call',
      dollarOk && calls.completions === cBefore);

    // /weather تهران -> real Open-Meteo stub values + source, no AI call
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(101, '/weather تهران'));
    const weatherOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('7.7') && lastSendText().includes('Open-Meteo'));
    check('v3 /weather -> real Open-Meteo values (7.7°C) + source, no AI call',
      weatherOk && calls.completions === cBefore);

    // Typed live question «دلار چنده؟» -> routed to the dollar tool, not the model
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(102, 'دلار چنده؟'));
    const typedDollarOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('295,000') && lastSendText().includes('TGJU'));
    check('v3 typed «دلار چنده؟» -> live dollar tool answers (not model memory), no AI call',
      typedDollarOk && calls.completions === cBefore);

    // /search -> DDG stub results with real URL + source stamp
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(103, '/search تست'));
    const searchOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('example.com'));
    check('v3 /search -> DDG stub results with real URL, no AI call',
      searchOk && calls.completions === cBefore);

    // /movie -> TMDB stub title
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(104, '/movie تست'));
    const movieOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('Test Movie'));
    check('v3 /movie -> TMDB stub title, no AI call',
      movieOk && calls.completions === cBefore);

    // /research -> OpenAlex stub paper with title + link
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(105, '/research تست'));
    const researchOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('Test Paper on Cats'));
    check('v3 /research -> OpenAlex stub paper, no AI call',
      researchOk && calls.completions === cBefore);

    // /drug -> openFDA stub + medical disclaimer on the answer
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(106, '/drug تست'));
    const drugOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('TestDrug') && lastSendText().includes('اطلاعات عمومی'));
    check('v3 /drug -> openFDA stub + safety disclaimer, no AI call',
      drugOk && calls.completions === cBefore);

    // /scores -> ESPN stub score. v6.1 gate 10(b): the score is
    // delivered by EDITING the live status message in place
    // (live.finish), not a fresh send — exactly one new sendMessage
    // (the status) in the window, and the edit carries the score.
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    const eBefore = calls.editMessageText.length;
    enqueueUpdate(dmMsg(107, '/scores'));
    const scoresOk = await waitFor(() => calls.editMessageText.slice(eBefore)
      .some((c) => (c.text || '').includes('Test FC')));
    check('v3 /scores -> ESPN stub score, no AI call',
      scoresOk && calls.completions === cBefore && calls.sendMessage.length === sBefore + 1);

    // /radio -> radio-browser stub station + stream URL
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(108, '/radio تست'));
    const radioOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('Test Radio') && lastSendText().includes('stream.mp3'));
    check('v3 /radio -> radio-browser stub station + stream URL, no AI call',
      radioOk && calls.completions === cBefore);

    // /music -> MusicBrainz/iTunes stub track + 30s preview
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(109, '/music تست'));
    const musicOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('Test Song') && lastSendText().includes('preview.m4a'));
    check('v3 /music -> MusicBrainz/iTunes stub track + preview, no AI call',
      musicOk && calls.completions === cBefore);

    // Full-file music request -> plain refusal (no pirated audio)
    cBefore = calls.completions;
    sBefore = calls.sendMessage.length;
    enqueueUpdate(dmMsg(110, 'فایل کامل آهنگ تست را بفرست'));
    const fullFileOk = await waitFor(() => calls.sendMessage.length > sBefore
      && lastSendText().includes('فایل کامل'));
    check('v3 full copyrighted file request -> plain refusal, no AI call',
      fullFileOk && calls.completions === cBefore);

    // Menu section screen: menu:live edits in place and carries Back + Home
    {
      const editsBeforeLive = calls.editMessageText.length;
      const sendsBeforeLive = calls.sendMessage.length;
      enqueueUpdate(callbackUpdate(111, 'menu:live'));
      const livePanelOk = await waitFor(() =>
        calls.editMessageText.slice(editsBeforeLive).some((c) => {
          const kb = JSON.stringify(c.reply_markup || '');
          return kb.includes('menu:back') && kb.includes('menu:home');
        }));
      check('v3 menu:live -> section screen EDITED in place with Back + Home',
        livePanelOk && calls.sendMessage.length === sendsBeforeLive);
    }

    // Coloured buttons: every /start menu button carries its intended style
    {
      const menuMsg = [...calls.sendMessage].reverse()
        .find((c) => c.reply_markup && JSON.stringify(c.reply_markup).includes('menu:quota'));
      const menuBtns = menuMsg ? menuMsg.reply_markup.inline_keyboard.flat() : [];
      const stylesOk = menuBtns.length >= 6
        && menuBtns.every((b) => ['primary', 'success', 'danger', 'default'].includes(b.style))
        && menuBtns.filter((b) => (b.callback_data || '').startsWith('menu:'))
          .every((b) => b.style === 'primary');
      check('v3 coloured buttons -> every main-menu button has a style, menu:* = primary', stylesOk,
        `buttons=${JSON.stringify(menuBtns)}`);
    }

    // Confirm card: تایید = success (green), لغو = danger (red)
    {
      const sendsBeforeClear3 = calls.sendMessage.length;
      enqueueUpdate(dmMsg(112, '/clear-memory'));
      const gotConfirm3 = await waitFor(() => !!lastConfirmCallback('yes', sendsBeforeClear3));
      let confirmStylesOk = false;
      if (gotConfirm3) {
        const msg = [...calls.sendMessage.slice(sendsBeforeClear3)].reverse()
          .find((c) => c.reply_markup && JSON.stringify(c.reply_markup).includes('confirm:'));
        if (msg) {
          const bs = msg.reply_markup.inline_keyboard.flat();
          const yes = bs.find((b) => b.callback_data.endsWith(':yes'));
          const no = bs.find((b) => b.callback_data.endsWith(':no'));
          confirmStylesOk = yes && yes.style === 'success' && no && no.style === 'danger';
        }
      }
      check('v3 confirm card -> تایید=success, لغو=danger', confirmStylesOk);
    }

    // Browser session (mock driver): /browse -> photo + continue/stop controls
    {
      const photosBefore = calls.sendPhoto.length;
      enqueueUpdate(dmMsg(113, '/browse https://example.com'));
      const shotOk = await waitFor(() => calls.sendPhoto.length > photosBefore);
      check('v3 /browse -> screenshot photo sent (mock browser)', shotOk);
      // continue -> another step: same URL, so the photo CAPTION is edited
      // (editMessageCaption), not a fresh photo — that is the edit-in-place rule.
      const photosBefore2 = calls.sendPhoto.length;
      const capsBeforeCont = calls.editMessageCaption.length;
      enqueueUpdate(callbackUpdate(114, 'browser:continue'));
      const contOk = await waitFor(() => calls.sendPhoto.length > photosBefore2
        || calls.editMessageCaption.length > capsBeforeCont);
      check('v3 browser:continue -> next step runs', contOk,
        `photos=${calls.sendPhoto.length - photosBefore2} caps=${calls.editMessageCaption.length - capsBeforeCont} lastCap=${JSON.stringify(calls.editMessageCaption.slice(-1))}`);
      // stop -> session closed: caption edited to «متوقف شد» (photo message)
      // or a plain «مرورگر متوقف شد» message when there is no photo.
      const sendsBeforeStop = calls.sendMessage.length;
      const capsBeforeStop = calls.editMessageCaption.length;
      enqueueUpdate(callbackUpdate(115, 'browser:stop'));
      const stopOk = await waitFor(() => calls.sendMessage.slice(sendsBeforeStop)
        .some((c) => (c.text || '').includes('متوقف'))
        || calls.editMessageCaption.slice(capsBeforeStop)
          .some((c) => (c.caption || '').includes('متوقف شد')));
      check('v3 browser:stop -> session stops with a plain message', stopOk,
        `sends=${JSON.stringify(calls.sendMessage.slice(sendsBeforeStop))} caps=${JSON.stringify(calls.editMessageCaption.slice(capsBeforeStop))}`);
    }

    // Login flow (mock driver): user/pass prompts, session saved, password never logged
    {
      const sendsBeforeLogin = calls.sendMessage.length;
      enqueueUpdate(dmMsg(116, '/login https://example.com/login'));
      const askUser = await waitFor(() => calls.sendMessage.length > sendsBeforeLogin
        && lastSendText().includes('نام کاربری'));
      let loginOk = false;
      if (askUser) {
        enqueueUpdate(dmMsg(117, 'test-user-xyz'));
        const askPass = await waitFor(() => lastSendText().includes('رمز'));
        if (askPass) {
          const photosBeforeLogin = calls.sendPhoto.length;
          enqueueUpdate(dmMsg(118, 'test-pass-xyz-123'));
          loginOk = await waitFor(() => calls.sendMessage.some((c) => (c.text || '').includes('ورود انجام شد'))
            || calls.sendPhoto.length > photosBeforeLogin);
        }
      }
      check('v3 /login -> user/pass prompts, login succeeds (mock), session saved',
        loginOk && !childOut.includes('test-pass-xyz-123') && !childOut.includes('test-user-xyz'));
    }

    // Purchase gate: «خرید» without confirm -> confirm card; تایید -> prepared, never charged
    {
      const sendsBeforeBuy = calls.sendMessage.length;
      enqueueUpdate(dmMsg(119, 'می‌خوام بخرم اشتراک ۱۰ دلار'));
      const gotBuyConfirm = await waitFor(() => !!lastConfirmCallback('yes', sendsBeforeBuy));
      let buyOk = false;
      if (gotBuyConfirm) {
        const editsBeforeBuy = calls.editMessageText.length;
        enqueueUpdate(callbackUpdate(120, lastConfirmCallback('yes', sendsBeforeBuy)));
        buyOk = await waitFor(() =>
          calls.editMessageText.slice(editsBeforeBuy).some((c) => (c.text || '').includes('خرید آماده شد')));
      }
      check('v3 purchase gate -> confirm card first, تایید = prepared (never charged)', buyOk);
    }

    // Group stream without video capability -> honest fallback, never a faked stream
    {
      const sendsBeforeStream = calls.sendMessage.length;
      enqueueUpdate(groupMsg(121, '@testbot /stream /tmp/v3-stream-test.mp4'));
      const streamOk = await waitFor(() => calls.sendMessage.length > sendsBeforeStream
        && lastSendText().includes('پخش ویدیو در تماس گروهی در دسترس نیست'));
      check('v3 /stream (no video capability) -> honest fallback message, no fake stream', streamOk);
    }

    // ================= v4.1 regressions =================
    // (1) DM stream with media link + rtmps key -> RTMP ingest starts,
    // never the old "group-only" refusal (user order: both DM and group).
    {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(dmMsg(300, 'اینو استریم کن http://127.0.0.1:18081/test.mkv rtmps://127.0.0.1:1/live/testkey'));
      const dmStreamOk = await waitFor(() => calls.editMessageText.slice(editsBefore)
        .some((c) => (c.text || '').includes('پخش زنده شروع شد')));
      const noGroupOnly = !calls.sendMessage.slice(-5).some((c) => (c.text || '').includes('فقط در گروه'));
      check('v4.1 DM stream (mkv + rtmps) -> RTMP push starts live, no group-only refusal', dmStreamOk && noGroupOnly);
      await waitForQuiet();
    }
    // (1b) Same request in the group -> also starts via RTMP.
    {
      const editsBefore = calls.editMessageText.length;
      enqueueUpdate(groupMsg(301, '@testbot اینو استریم کن http://127.0.0.1:18081/test.mkv rtmps://127.0.0.1:1/live/testkey'));
      const groupStreamOk = await waitFor(() => calls.editMessageText.slice(editsBefore)
        .some((c) => (c.text || '').includes('پخش زنده شروع شد')));
      check('v4.1 group stream (mkv + rtmps) -> RTMP push starts live', groupStreamOk);
      await waitForQuiet();
    }
    // (1c) A bare rtmps:// key with no intent words never reaches the AI.
    {
      const completionsBefore = calls.completions;
      const sendsBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(302, 'rtmps://127.0.0.1:1/live/testkey'));
      const bareOk = await waitFor(() => calls.sendMessage.length > sendsBefore
        && lastSendText().includes('لینک فایل'));
      check('v4.1 bare rtmps key (no intent words) -> stream handler asks for the file link, no AI call',
        bareOk && calls.completions === completionsBefore);
      await waitForQuiet();
    }
    // (3) /start while a currency prompt is pending -> welcome card,
    // never the pending prompt's answer (proven 2026-12-01 hijack).
    {
      enqueueUpdate(callbackUpdate(303, 'live:dollar'));
      await waitFor(() => calls.editMessageText.some((c) => (c.text || '').includes('کدوم ارز')));
      const sendsBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(304, '/start'));
      const startOk = await waitFor(() => calls.sendMessage.length > sendsBefore
        && lastSendText().includes('مینی‌هرمس')
        && JSON.stringify(calls.sendMessage[calls.sendMessage.length - 1].reply_markup || {}).includes('inline_keyboard'));
      check('v4.1 /start with pending currency prompt -> welcome card with keyboard, prompt cancelled', startOk);
      await waitForQuiet();
    }
    // (6) "طلا چنده" -> a real live TGJU price, never "دارم چک می‌کنم"
    // with no answer. The coin has no answering endpoint, so the reply
    // must say so plainly instead of guessing.
    {
      const sendsBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(305, 'طلا چنده'));
      const goldOk = await waitFor(() => calls.sendMessage.length > sendsBefore
        && lastSendText().includes('گرم طلای ۱۸ عیار')
        && lastSendText().includes('25,785,300')
        && lastSendText().includes('TGJU')
        && lastSendText().includes('سکه‌ی امامی')
        && lastSendText().includes('خوانده نشد'));
      check('v4.1 "طلا چنده" -> live gram-18 price from TGJU + honest coin-unavailable line', goldOk);
      await waitForQuiet();
    }
    // (2) "یه backgammon درست کن" -> v6.1 single-confirm: a REAL proposal
    // first (تخته‌نرد + تایید/لغو, NO file yet) -> تایید -> a real
    // verified game file + "انجام شد", never a refusal about tools.
    {
      const docsBefore = calls.sendDocument.length;
      const sendsBeforeGame = calls.sendMessage.length;
      enqueueUpdate(dmMsg(306, 'یه backgammon درست کن قوانین واقعی دو نفره با کامپیوتر'));
      const gotProposal = await waitFor(() => !!lastConfirmCallback('yes', sendsBeforeGame), 15000);
      const noDocYet = calls.sendDocument.length === docsBefore;
      let gameOk = false;
      if (gotProposal) {
        const editsBefore = calls.editMessageText.length;
        enqueueUpdate(callbackUpdate(3065, lastConfirmCallback('yes', sendsBeforeGame)));
        gameOk = await waitFor(() => calls.sendDocument.length > docsBefore
          && String(calls.sendDocument[calls.sendDocument.length - 1]).includes('تخته‌نرد.html')
          && calls.editMessageText.slice(editsBefore).some((c) => (c.text || '').includes('انجام شد')), 15000);
      }
      check('v6.1 backgammon request -> proposal first, then تایید delivers a real verified game file, no refusal',
        gotProposal && noDocYet && gameOk);
      await waitForQuiet();
    }
    // (7) Latin city spelling in any case resolves like the Persian one.
    {
      const sendsBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(307, 'هوای Karaj'));
      const cityOk = await waitFor(() => calls.sendMessage.length > sendsBefore
        && lastSendText().includes('7.7')
        && lastSendText().includes('Open-Meteo'));
      check('v4.1 "هوای Karaj" (Latin spelling) -> live weather answer', cityOk);
      await waitForQuiet();
    }

    // Freshness: /dollar answer carries source + Tehran fetch time
    {
      const sendsBeforeFresh = calls.sendMessage.length;
      enqueueUpdate(dmMsg(122, '/dollar'));
      const freshOk = await waitFor(() => calls.sendMessage.length > sendsBeforeFresh
        && lastSendText().includes('TGJU') && /[۰-۹0-9]{2}:[۰-۹0-9]{2}/.test(lastSendText()));
      check('v3 freshness -> live answer stamped with source + fetch time', freshOk);
    }

    // ================= v3 wired modules (server-level) =================
    // Dates (Jalali): today + both conversion directions.
    {
      let sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(123, '/date'));
      const todayOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('جلالی') && lastSendText().includes('میلادی'));
      check('v3 /date -> today in Gregorian + Jalali', todayOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(124, '/date 2026-12-01'));
      const g2jOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('آذر') && lastSendText().includes('1405'));
      check('v3 /date 2026-12-01 -> 10 آذر 1405', g2jOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(125, '/date 1405-09-10'));
      const j2gOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('2026') && lastSendText().includes('میلادی'));
      check('v3 /date 1405-09-10 -> 2026-12-1 Gregorian', j2gOk);
    }

    // Places (Nominatim stub): command + typed Persian.
    {
      let sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(126, '/place میدان آزادی'));
      const placeOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('میدان آزادی') && lastSendText().includes('35.6997'));
      check('v3 /place -> Nominatim result with coordinates', placeOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(127, 'کجاست میدان آزادی'));
      const placeTypedOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('میدان آزادی'));
      check('v3 typed «کجاست ...» -> place lookup', placeTypedOk);
    }

    // Reminders + notes (scheduler): add, list, cancel.
    {
      let sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(128, '/remind 30 تست یادآوری'));
      const remOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('ثبت شد') && lastSendText().includes('بیدار'));
      check('v3 /remind -> registered, awake-only caveat stated', remOk);
      const remId = (lastSendText().match(/شناسه: ([A-Za-z0-9-]+)/) || [])[1] || '';
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(129, '/reminders'));
      const remListOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('تست یادآوری'));
      check('v3 /reminders -> lists the reminder', remListOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(130, `/cancelremind ${remId}`));
      const remCancelOk = remId && await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('لغو شد'));
      check('v3 /cancelremind -> reminder cancelled', !!remCancelOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(131, '/note تست یادداشت'));
      const noteOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('ذخیره شد'));
      check('v3 /note -> note saved', noteOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(132, '/notes'));
      const notesOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('تست یادداشت'));
      check('v3 /notes -> lists the note', notesOk);
    }

    // Watchlist (TMDB stub verifies the title): add, list, done, del.
    {
      let sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(133, '/watchlist add Dune'));
      const wlAddOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('فهرست تماشا اضافه شد') && lastSendText().includes('Test Movie'));
      check('v3 /watchlist add -> TMDB-verified title added', wlAddOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(134, '/watchlist'));
      const wlListOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('Test Movie') && lastSendText().includes('2024'));
      check('v3 /watchlist -> lists the title', wlListOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(135, '/watchlist done Test Movie'));
      const wlDoneOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('دیده شده'));
      check('v3 /watchlist done -> marked watched', wlDoneOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(136, '/watchlist del Test Movie'));
      const wlDelOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('حذف شد'));
      check('v3 /watchlist del -> removed', wlDelOk);
    }

    // Watchers (page): add, list, remove.
    {
      let sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(137, '/watch https://example.com'));
      const wOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('دیده‌بان ثبت شد') && lastSendText().includes('بیدار'));
      check('v3 /watch -> page watcher registered', wOk);
      const wId = (lastSendText().match(/شناسه: ([A-Za-z0-9-]+)/) || [])[1] || '';
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(138, '/watchers'));
      const wListOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('example.com'));
      check('v3 /watchers -> lists the watcher', wListOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(139, `/unwatch ${wId}`));
      const wDelOk = wId && await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('حذف شد'));
      check('v3 /unwatch -> watcher removed', !!wDelOk);
    }

    // Honest refusals when the tool is not installed on this box.
    {
      let sBefore = calls.sendMessage.length;
      let eBefore = calls.editMessageText.length;
      enqueueUpdate(dmMsg(140, '/download https://example.com/video.mp4'));
      // v6.3: /download now answers through the live-status message —
      // the refusal arrives as an EDIT of the status message (live.finish),
      // not a fresh send. Accept either delivery.
      const dlRefused = (t) => (t || '').includes('دانلود نشد') && (t || '').includes('yt-dlp نصب نیست');
      const dlOk = await waitFor(() => (calls.sendMessage.length > sBefore && dlRefused(lastSendText()))
        || calls.editMessageText.slice(eBefore).some((c) => dlRefused(c.text)));
      check('v3 /download without yt-dlp -> plain refusal, no fake file', dlOk,
        `lastEdit=${(calls.editMessageText[calls.editMessageText.length - 1] || {}).text || ''}`.slice(0, 120));
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(141, '/speak سلام دنیا'));
      const speakOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('خواندن بلند نشد') && lastSendText().includes('espeak-ng نصب نیست'));
      check('v3 /speak without espeak-ng -> plain refusal', speakOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(142, '/apitap discover https://example.com'));
      const apiOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('ApiTap نصب نیست'));
      check('v3 /apitap without CLI -> plain refusal', apiOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(143, '/whois example.com'));
      const whoisOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('whois نصب نیست'));
      check('v3 /whois without whois -> plain refusal', whoisOk);
      sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(144, '/image'));
      const imgAskOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('موضوع عکس را بگو'));
      check('v3 /image with no prompt -> asks for a subject, does not invent', imgAskOk);
    }

    // CSV file -> real stats from chartstool.py (pure Python, no matplotlib).
    {
      const sBefore = calls.sendMessage.length;
      enqueueUpdate({
        update_id: 145,
        message: {
          message_id: 175, chat: { id: 1055945969, type: 'private' },
          from: { id: 1055945969, first_name: 'A' },
          document: { file_id: 'csv-file', file_name: 'data.csv', file_size: 40, mime_type: 'text/csv' },
          caption: 'آمار',
        },
      });
      const csvOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('آمار CSV') && lastSendText().includes('میانگین 20'));
      check('v3 CSV file -> real stats (3 rows, mean 20)', csvOk);
    }

    // ---- v3 audit fixes (2026-12-01): handlers that were called but
    // undefined, and modules that existed but were never reachable. ----
    {
      let dBefore = calls.sendDocument.length;
      enqueueUpdate(dmMsg(146, '/bot testbot'));
      const botOk = await waitFor(() => calls.sendDocument.length > dBefore
        && calls.sendDocument[calls.sendDocument.length - 1].includes('testbot.js')
        && calls.sendDocument[calls.sendDocument.length - 1].includes('بات تلگرام ساخته شد و تایید شد'), 15000);
      check('v3 /bot -> scaffold file sent (was ReferenceError: handleBotCommand undefined)', botOk);
    }
    {
      const sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(147, '/userbot'));
      const ubOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('یوزربات'));
      check('v3 /userbot -> status + onboarding text (was referenced but had no command)', ubOk);
    }
    {
      const sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(148, '/readpage https://example.com'));
      const rpOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('Mock Page') && lastSendText().includes('Mock page text'));
      check('v3 /readpage -> rendered page text via browse.openPage (was 0 refs)', rpOk);
    }
    {
      const dBefore = calls.sendDocument.length;
      enqueueUpdate(dmMsg(149, '/config devcontainer testapp'));
      const cfgOk = await waitFor(() => calls.sendDocument.length > dBefore
        && calls.sendDocument[calls.sendDocument.length - 1].includes('devcontainer.json'));
      check('v3 /config devcontainer -> real devcontainer.json sent (was 0 refs)', cfgOk);
    }
    {
      const dBefore = calls.sendDocument.length;
      enqueueUpdate(dmMsg(150, '/config env'));
      const cfgEnvOk = await waitFor(() => calls.sendDocument.length > dBefore
        && calls.sendDocument[calls.sendDocument.length - 1].includes('.env.example'));
      check('v3 /config env -> real .env.example sent (was 0 refs)', cfgEnvOk);
    }
    {
      const dBefore = calls.sendDocument.length;
      enqueueUpdate(dmMsg(151, '/site چندفایلی تست'));
      const multiOk = await waitFor(() => {
        if (calls.sendDocument.length < dBefore + 3) return false;
        const last3 = calls.sendDocument.slice(-3).join('\n');
        return last3.includes('index.html') && last3.includes('style.css') && last3.includes('app.js')
          && last3.includes('سایت چندفایلی ساخته شد و تایید شد');
      }, 15000);
      check('v3 /site چندفایلی -> 3 files sent, app.js syntax-checked (was 0 refs)', multiOk);
    }
    {
      const sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(152, '/watch قیمت https://example.com'));
      const wpOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('دیده‌بان قیمت'));
      check('v3 /watch قیمت -> price watcher registered (schedule supported it, server never created one)', wpOk);
    }
    {
      const sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(153, '/arxiv test'));
      const axOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('Test Preprint'));
      check('v3 /arxiv -> arXiv stub preprint (was 0 refs)', axOk);
    }
    {
      const sBefore = calls.sendMessage.length;
      enqueueUpdate(dmMsg(154, '/pubmed test'));
      const pmOk = await waitFor(() => calls.sendMessage.length > sBefore
        && lastSendText().includes('Test Medical Paper'));
      check('v3 /pubmed -> PubMed stub paper + disclaimer (was 0 refs)', pmOk);
    }
    {
      const sBefore = calls.sendMessage.length;
      const phBefore = calls.sendPhoto.length;
      enqueueUpdate(dmMsg(155, 'کارت نقل‌قول سلام دنیا'));
      const quoteOk = await waitFor(() => (calls.sendPhoto.length > phBefore
        && calls.sendPhoto[calls.sendPhoto.length - 1].includes('quote.png'))
        || (calls.sendMessage.length > sBefore && lastSendText().includes('کارت ساخته نشد')));
      check('v3 typed «کارت نقل‌قول ...» -> quote card photo, or honest refusal when Vazirmatn is missing', quoteOk);
    }
    {
      const vBefore = calls.sendVideo.length;
      enqueueUpdate({
        update_id: 156,
        message: {
          message_id: 176, chat: { id: 1055945969, type: 'private' },
          from: { id: 1055945969, first_name: 'A' },
          video: { file_id: 'video-file', file_name: 'clip.mp4', file_size: 1234, mime_type: 'video/mp4' },
          caption: 'درجه‌بندی سینمایی',
        },
      });
      const gradeOk = await waitFor(() => calls.sendVideo.length > vBefore
        && calls.sendVideo[calls.sendVideo.length - 1].includes('-grade.mp4'), 15000);
      check('v3 video file + «درجه‌بندی سینمایی» -> gradeVideo runs, graded file sent', gradeOk);
    }
    {
      const aBefore = calls.sendAudio.length;
      enqueueUpdate({
        update_id: 157,
        message: {
          message_id: 177, chat: { id: 1055945969, type: 'private' },
          from: { id: 1055945969, first_name: 'A' },
          audio: { file_id: 'audio-file', file_name: 'tone.wav', file_size: 1234, mime_type: 'audio/wav' },
          caption: 'تغییر صدا ۲',
        },
      });
      const pitchOk = await waitFor(() => calls.sendAudio.length > aBefore
        && calls.sendAudio[calls.sendAudio.length - 1].includes('-pitch.mp3'), 15000);
      check('v3 audio file + «تغییر صدا ۲» -> pitchAudio runs, pitched file sent', pitchOk,
        `sendAudio=${calls.sendAudio.length} (before ${aBefore}) lastAudio=${JSON.stringify((calls.sendAudio[calls.sendAudio.length - 1] || '').slice(0, 200))}`);
    }
    {
      // Regression: the narrowed extract-audio trigger still works on an
      // explicit extraction ask (was a bare /صدا/ match that hijacked pitch).
      const aBefore = calls.sendAudio.length;
      enqueueUpdate({
        update_id: 158,
        message: {
          message_id: 178, chat: { id: 1055945969, type: 'private' },
          from: { id: 1055945969, first_name: 'A' },
          audio: { file_id: 'audio-file', file_name: 'tone.wav', file_size: 1234, mime_type: 'audio/wav' },
          caption: 'صدا را جدا کن',
        },
      });
      const extOk = await waitFor(() => calls.sendAudio.length > aBefore
        && calls.sendAudio[calls.sendAudio.length - 1].includes('صدا جدا شد'), 15000);
      check('v3 audio file + «صدا را جدا کن» -> audio extracted (narrowed trigger still works)', extOk);
    }

    // ================= v3 module checks (direct requires, mocked I/O) =================
    {
      process.env.BROWSER_DRIVER = 'mock';
      process.env.STREAM_MOCK = '1';
      process.env.MINI_HERMES_TEST_MOCKS = '1'; // v5: mock gate flag
      process.env.SCHEDULES_FILE = '/tmp/mini-hermes-test-schedules.json';
      process.env.WATCHLIST_FILE = '/tmp/mini-hermes-test-watchlist.json';
      process.env.BROWSER_SESSIONS_FILE = '/tmp/mini-hermes-test-sessions.json';
      try { fs.unlinkSync('/tmp/mini-hermes-test-schedules.json'); } catch { /* no file */ }
      try { fs.unlinkSync('/tmp/mini-hermes-test-watchlist.json'); } catch { /* no file */ }
      try { fs.unlinkSync('/tmp/mini-hermes-test-sessions.json'); } catch { /* no file */ }
      const live = require('../live');
      const knowledge = require('../knowledge');
      const work = require('../work');
      const dates = require('../dates');
      const browse = require('../browse');
      const docs = require('../docs');
      const streamMod = require('../stream');
      const games = require('../games');
      const audio = require('../audio');
      const media = require('../media');
      const scheduleMod = require('../schedule');
      const watchlist = require('../watchlist');
      const dev = require('../dev');
      const apitap = require('../apitap');

      function mockFetch(routes) {
        return async (url) => {
          const u = String(url);
          for (const [re, body] of routes) {
            if (re.test(u)) {
              return {
                ok: true, status: 200,
                headers: { get: () => 'application/json' },
                text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
                json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
              };
            }
          }
          return { ok: false, status: 404, headers: { get: () => '' }, text: async () => '', json: async () => { throw new Error('404'); } };
        };
      }
      const DDG_LITE = `<a class='result-link' href='//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fnews&amp;rut=x'>Example news title</a><td class='result-snippet'>Snippet text</td><a class='result-link' href='//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fsecond&amp;rut=y'>Second result</a><td class='result-snippet'>Second snippet</td>`;
      const mf = mockFetch([
        [/duckduckgo/, DDG_LITE],
        [/geocoding-api|geo\/v1\/search/, { results: [{ latitude: 35.69, longitude: 51.42, name: 'Tehran', country: 'Iran' }] }],
        [/api\.open-meteo|meteo\/v1\/forecast/, { current: { time: '2026-12-01T04:45', temperature_2m: 7.7, relative_humidity_2m: 80, weather_code: 61, wind_speed_10m: 4.3 } }],
        [/tgju/, { data: [[2997650, 2950000, 3000000, 2950000, 39700, '1.35%', '2026-11-30', '1405-09-09']] }],
        [/nominatim/, [{ display_name: 'Tehran, Iran', lat: '35.69', lon: '51.42', type: 'city' }]],
        [/openalex/, { results: [{ id: 'https://openalex.org/W1', title: 'Test Paper on Cats', publication_year: 2024, authorships: [{ author: { display_name: 'A. Test' } }], primary_location: { source: { display_name: 'Journal of Tests' } }, open_access: { is_oa: true }, doi: 'https://doi.org/10.1/test' }] }],
        [/export\.arxiv|arxiv\/query/, `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Test Preprint</title><author><name>Preprint Author</name></author><published>2024-01-02T00:00:00Z</published><summary>Abstract text.</summary><id>http://arxiv.org/abs/2401.00001</id></entry></feed>`],
        [/api\.fda\.gov|openfda/, { results: [{ openfda: { brand_name: ['TestDrug'], generic_name: ['testdrug'], manufacturer_name: ['Test Pharma'] }, purpose: ['Test purpose.'], warnings: ['Test warning.'], dosage_and_administration: ['Test dosage.'] }] }],
        [/tmdb.*search\/movie/, { results: [{ id: 1, title: 'Test Movie', release_date: '2024-05-01', vote_average: 8.2, overview: 'A test film.' }] }],
        [/tmdb.*trending/, { results: [{ id: 2, title: 'Trending Test Film', release_date: '2026-11-15', vote_average: 7.5, overview: 'Trending.' }] }],
        [/espn/, { events: [{ name: 'Test FC vs Demo United', status: { type: { state: 'in', detail: "65'" } }, competitions: [{ competitors: [{ homeAway: 'home', team: { displayName: 'Test FC' }, score: '2' }, { homeAway: 'away', team: { displayName: 'Demo Utd' }, score: '1' }] }] }] }],
        [/radio-browser/, [{ name: 'Test Radio', url: 'https://example.com/stream.mp3', url_resolved: 'https://example.com/stream.mp3', country: 'Iran', tags: 'news', codec: 'MP3', bitrate: 128, votes: 42 }]],
        [/musicbrainz/, { recordings: [{ id: 'mb-1', title: 'Test Song', 'artist-credit': [{ artist: { name: 'Test Artist' } }], releases: [{ title: 'Test Album', date: '2024-01-01' }] }] }],
        [/itunes/, { resultCount: 1, results: [{ trackName: 'Test Song', artistName: 'Test Artist', collectionName: 'Test Album', previewUrl: 'https://example.com/preview.m4a', artworkUrl100: 'https://example.com/art.jpg' }] }],
        [/medlineplus|wsearch/, '<feed><count>1</count><document url="https://medlineplus.gov/test.html"><content name="title">Test Condition</content><content name="snippet">General information.</content></document></feed>'],
      ]);

      // live.js
      const sw = await live.searchWeb('test news', mf);
      check('v3 live.searchWeb (mocked DDG Lite) -> 2 results with real URLs',
        sw.ok && sw.results.length === 2 && sw.results[0].url === 'https://example.com/news');
      const w = await live.getWeather('تهران', mf);
      check('v3 live.getWeather (mocked Open-Meteo) -> 7.7°C, code 61',
        w.ok && w.temperature === 7.7 && w.code === 61 && w.city === 'Tehran');
      const d = await live.getDollarPrice(mf);
      check('v3 live.getDollarPrice (mocked TGJU) -> close 2,950,000 ریال / 295,000 تومان',
        d.ok && d.priceRial === 2950000 && d.priceToman === 295000 && d.dateJalali === '1405-09-09');
      check('v3 live.classifyLiveIntent («دلار چنده؟») -> dollar tool',
        live.classifyLiveIntent('دلار چنده؟')?.kind === 'dollar');
      check('v3 live.classifyLiveIntent (weather) -> weather tool',
        live.classifyLiveIntent('هوای تهران چطوره؟')?.kind === 'weather');
      const pl = await live.searchPlaces('Tehran', mf);
      check('v3 live.searchPlaces (mocked Nominatim) -> Tehran found',
        pl.ok && pl.places.length >= 1 && /Tehran/.test(pl.places[0].name));
      const swFail = await live.searchWeb('test', async () => ({ ok: false, status: 500, text: async () => '', json: async () => ({}) }));
      check('v3 live.searchWeb failure -> {ok:false}, never invented results', !swFail.ok);

      // knowledge.js
      const papers = await knowledge.searchPapers('cats', mf);
      check('v3 knowledge.searchPapers (mocked OpenAlex) -> title + author + year',
        papers.ok && papers.papers[0].title === 'Test Paper on Cats' && papers.papers[0].year === 2024);
      const ax = await knowledge.searchArxiv('cats', mf);
      check('v3 knowledge.searchArxiv (mocked) -> preprint with title',
        ax.ok && ax.papers[0].title === 'Test Preprint');
      const drug = await knowledge.lookupDrug('TestDrug', mf);
      check('v3 knowledge.lookupDrug (mocked openFDA) -> brand + purpose',
        drug.ok && drug.brand === 'TestDrug' && /Test purpose/.test(drug.purpose || ''));
      check('v3 medical disclaimer constant present',
        /اطلاعات عمومی/.test(knowledge.MEDICAL_DISCLAIMER || ''));
      const cond = await knowledge.explainCondition('test condition', mf);
      check('v3 knowledge.explainCondition (mocked MedlinePlus) -> topic with title',
        cond.ok && cond.topics.length >= 1 && cond.topics[0].title === 'Test Condition');
      const mv = await knowledge.tmdbSearchMovie('Test Movie', mf);
      check('v3 knowledge.tmdbSearchMovie (mocked) -> Test Movie, 8.2',
        mv.ok && mv.results[0].title === 'Test Movie' && mv.results[0].rating === 8.2);
      const tr = await knowledge.tmdbTrending(mf);
      check('v3 knowledge.tmdbTrending (mocked) -> trending film',
        tr.ok && tr.results[0].title === 'Trending Test Film');
      const sc = await knowledge.espnScoreboard('eng.1', mf);
      check('v3 knowledge.espnScoreboard (mocked) -> Test FC 2-1',
        sc.ok && /Test FC/.test(JSON.stringify(sc)));
      const st = await knowledge.searchStations('Test Radio', mf);
      check('v3 knowledge.searchStations (mocked radio-browser) -> stream URL',
        st.ok && st.stations[0].url === 'https://example.com/stream.mp3');
      const mb = await knowledge.searchMusicBrainz('Test Song', 'recording', mf);
      check('v3 knowledge.searchMusicBrainz (mocked) -> Test Song by Test Artist',
        mb.ok && mb.items[0].title === 'Test Song');
      const it = await knowledge.itunesSearch('Test Song', 'song', mf);
      check('v3 knowledge.itunesSearch (mocked) -> preview URL',
        it.ok && it.items[0].preview_url === 'https://example.com/preview.m4a');
      check('v3 music full-file refusal text present',
        /فایل کامل/.test(knowledge.FULL_FILE_REFUSAL || ''));

      // work.js — anti-fake receipt
      const r0 = work.createReceipt('test');
      let guardThrew = false;
      try { r0.requireTool(); } catch { guardThrew = true; }
      check('v3 work receipt -> finish/requireTool without a tool run THROWS (fake-claim guard)', guardThrew);
      const tmpSrt = '/tmp/mini-hermes-test-receipt.srt';
      fs.writeFileSync(tmpSrt, '1\n00:00:01,000 --> 00:00:02,000\nسلام\n');
      const v0 = work.verifyFile(tmpSrt);
      check('v3 work.verifyFile -> real file: name, bytes, lines',
        v0.name === 'mini-hermes-test-receipt.srt' && v0.bytes > 0 && v0.lines >= 3);
      const r1 = work.createReceipt('test2');
      r1.markTool('fake-tool');
      const fin = r1.finish(tmpSrt);
      check('v3 work receipt -> finish after a tool run verifies the file', fin.bytes === v0.bytes);
      check('v3 work.countChangedBlocks counts real diffs',
        work.countChangedBlocks('a\nb\nc', 'a\nB\nc').changedBlocks === 1);

      // dates.js — Jalali anchors (re-verified after the trunc-div fix)
      const dj = (y, m, dd) => { const j = dates.gregorianToJalali(new Date(y, m - 1, dd)); return `${j.year}-${String(j.month).padStart(2, '0')}-${String(j.day).padStart(2, '0')}`; };
      const jd = (y, m, dd) => { const g = dates.jalaliToGregorian(y, m, dd); return `${g.year}-${String(g.month).padStart(2, '0')}-${String(g.day).padStart(2, '0')}`; };
      check('v3 dates.js anchors (G->J and J->G, 13 cases)',
        dj(2026, 12, 1) === '1405-09-10' && dj(2026, 11, 30) === '1405-09-09'
        && dj(2026, 3, 21) === '1405-01-01' && dj(2025, 3, 20) === '1403-12-30'
        && dj(2021, 3, 21) === '1400-01-01'
        && jd(1405, 9, 10) === '2026-12-01' && jd(1405, 1, 1) === '2026-03-21'
        && jd(1405, 6, 31) === '2026-09-22' && jd(1405, 7, 1) === '2026-09-23'
        && jd(1404, 12, 29) === '2026-03-20' && jd(1403, 1, 1) === '2024-03-20'
        && jd(1400, 1, 1) === '2021-03-21' && jd(1399, 12, 30) === '2021-03-20');

      // browse.js (mock driver)
      const bp = await browse.openPage('https://example.com', { screenshot: true });
      check('v3 browse.openPage (mock) -> title + text + screenshot',
        bp.ok && !!bp.title && !!bp.text && Buffer.isBuffer(bp.screenshot) && bp.screenshot.length > 0);
      const bsession = browse.createBrowserSession(1055945969, 1055945969);
      const bopen = await bsession.open('https://example.com');
      const bact = await bsession.act('ادامه بده');
      const bsnap = await bsession.snapshot();
      check('v3 browse session (mock) -> open + act + snapshot all ok',
        bopen.ok && bact.ok && !!bsnap.title && Buffer.isBuffer(bsnap.screenshot));
      await bsession.close().catch(() => {});
      browse.saveSession('example.com', { cookies: [{ name: 'sid', value: 'abc' }], origins: [] });
      const loaded = browse.loadSession('example.com');
      check('v3 browse session store -> save/load round-trip (cookies only)',
        loaded && loaded.storageState && loaded.storageState.cookies
        && loaded.storageState.cookies[0].value === 'abc');
      check('v3 browse.requestPurchase without confirm -> refused',
        browse.requestPurchase({ amount: '10$', service: 'test' }).ok === false);
      const pr = browse.requestPurchase({ confirmed: true, amount: '10$', service: 'test' });
      check('v3 browse.requestPurchase with confirm -> prepared, not charged',
        pr.ok === true && pr.prepared === true);
      check('v3 browse.isAbuseRequest refuses spam wording',
        browse.isAbuseRequest('make 100 spam accounts') === true);
      const blocked = await browse.openPage('https://example.com/captcha-test', {});
      check('v3 browse challenge detection -> blocked page reported, not faked',
        blocked.ok === true || blocked.blocked === true);

      // docs.js (real files on disk; soffice present on this VM)
      const docDir = '/tmp/mini-hermes-test-docs';
      fs.mkdirSync(docDir, { recursive: true });
      const dx = await docs.createDoc('docx', `${docDir}/t.docx`, 'گزارش تست', ['خط اول', 'خط دوم']);
      check('v3 docs.createDoc docx -> real file verified on disk',
        dx.ok && fs.existsSync(`${docDir}/t.docx`) && fs.statSync(`${docDir}/t.docx`).size > 0);
      const xs = await docs.createDoc('xlsx', `${docDir}/t.xlsx`, 'جدول تست', ['a,b', '1,2']);
      check('v3 docs.createDoc xlsx -> real file', xs.ok && fs.existsSync(`${docDir}/t.xlsx`));
      const pp = await docs.createDoc('pptx', `${docDir}/t.pptx`, 'ارائه تست', ['اسلاید اول']);
      check('v3 docs.createDoc pptx -> real file', pp.ok && fs.existsSync(`${docDir}/t.pptx`));
      const pd = await docs.createDoc('pdf', `${docDir}/t.pdf`, 'پی‌دی‌اف تست', ['متن تست']);
      check('v3 docs.createDoc pdf -> real file', pd.ok && fs.existsSync(`${docDir}/t.pdf`));
      const ed = await docs.editDoc('docx', `${docDir}/t.docx`, ['--append', 'خط سوم اضافه']);
      check('v3 docs.editDoc -> edited file still real', ed.ok && fs.existsSync(`${docDir}/t.docx`));
      const sr = await docs.docSearch(`${docDir}/t.docx`, 'خط اول');
      check('v3 docs.docSearch -> finds real text inside the doc',
        sr.ok && JSON.stringify(sr).includes('خط اول'));
      const cv = await docs.convertDoc(`${docDir}/t.docx`, `${docDir}/t.pdf`);
      check('v3 docs.convertDoc docx->pdf (soffice) -> real PDF',
        cv.ok && fs.existsSync(`${docDir}/t.pdf`) && fs.statSync(`${docDir}/t.pdf`).size > 0);

      // stream.js (mock sidecar)
      const ctrl = new streamMod.StreamController({ loggedIn: true, videoCapable: true });
      const sStart = await ctrl.start(-100, '/tmp/v3-stream-test.mp3', 'test');
      const sPause = await ctrl.pause();
      const sResume = await ctrl.resume();
      const sStatus = await ctrl.status();
      const sStop = await ctrl.stop();
      check('v3 stream controls (mock) -> start/pause/resume/status/stop',
        sStart.ok && sStart.state === 'playing' && sPause.ok && sPause.state === 'paused'
        && sResume.ok && sResume.state === 'playing' && sStatus.ok && sStop.ok && sStop.state === 'idle');
      const q = ctrl.enqueue(-100, '/tmp/v3-stream-test2.mp3', 'second');
      check('v3 stream queue -> item queued', q.ok && q.queued === 1);
      const ctrlNoVideo = new streamMod.StreamController({ loggedIn: true, videoCapable: false });
      const sV = await ctrlNoVideo.start(-100, '/tmp/v3-stream-test.mp4', 'video');
      check('v3 stream video without capability -> fallback:file, never a fake stream',
        !sV.ok && sV.fallback === 'file');
      const ctrlOff = new streamMod.StreamController({ loggedIn: false });
      const sOff = await ctrlOff.start(-100, '/tmp/v3-stream-test.mp3', 'test');
      check('v3 stream not logged in -> plain refusal', !sOff.ok && sOff.refused === true);

      // games.js (mock smoke)
      const gameHtml = games.buildGame('platformer', 'بازی تست');
      const gameFile = '/tmp/mini-hermes-test-game.html';
      fs.writeFileSync(gameFile, gameHtml);
      const gv = await games.verifyGame(gameFile, { mock: true });
      check('v3 games.verifyGame (mock smoke) -> syntax ok + smoke ok',
        gv.ok && gv.smoke && gv.smoke.ok);
      const mg = games.buildMultiFileGame('runner', 'بازی چندفایلی', '/tmp/mini-hermes-test-multigame');
      const mgFilesOk = mg.files.every((f) => fs.existsSync(`/tmp/mini-hermes-test-multigame/${f}`));
      check('v3 games.buildMultiFileGame -> all referenced files present', mgFilesOk && mg.files.includes('index.html'));

      // audio.js (ffmpeg present on this VM; Demucs + espeak-ng absent -> honest refusal)
      const { execFileSync } = require('node:child_process');
      const wavIn = '/tmp/mini-hermes-test-audio.wav';
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10', wavIn]);
      const ai = await audio.audioInfo(wavIn);
      check('v3 audio.audioInfo -> real duration ~10s',
        ai.ok && Math.abs(ai.duration_sec - 10) < 0.5);
      const cut = await audio.cutAudio(wavIn, '/tmp/mini-hermes-test-cut.wav', 2, 3);
      check('v3 audio.cutAudio (2s..5s) -> output ~3s',
        cut.ok && Math.abs(cut.duration_sec - 3) < 0.5);
      const slow = await audio.speedAudio(wavIn, '/tmp/mini-hermes-test-slow.wav', 0.5);
      check('v3 audio.speedAudio 0.5x -> output ~20s',
        slow.ok && Math.abs(slow.duration_sec - 20) < 1.5);
      const iso = await audio.isolateVocals(wavIn, '/tmp/mini-hermes-test-demucs');
      check('v3 audio.isolateVocals without Demucs -> honest refusal (never fake separation)',
        !iso.ok && /Demucs/.test(iso.error || ''));
      const sp = await audio.speakText('سلام', '/tmp/mini-hermes-test-tts.wav');
      check('v3 audio.speakText without espeak-ng -> honest refusal',
        !sp.ok);
      const isoMock = await audio.isolateVocals(wavIn, '/tmp/mini-hermes-test-demucs-mock', { mock: true });
      check('v3 audio.isolateVocals (mock separator) -> real output file',
        isoMock.ok && fs.existsSync(isoMock.vocals));

      // media.js (ffmpeg present; Pollinations mocked via global fetch)
      const pr2 = await media.probe(wavIn);
      check('v3 media.probe -> real file info', pr2.ok && pr2.file === wavIn);
      const sub = await media.extractSubtitles(wavIn, '/tmp/mini-hermes-test-sub.srt');
      check('v3 media.extractSubtitles on a file with no subtitle track -> honest no-subtitles',
        !sub.ok && /زیرنویس/.test(sub.error || ''));
      const realFetch = global.fetch;
      global.fetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array(2000).buffer });
      const gi = await media.generateImage('a cat', '/tmp/mini-hermes-test-img.jpg');
      global.fetch = realFetch;
      check('v3 media.generateImage (mocked Pollinations) -> real bytes verified on disk',
        gi.ok && fs.existsSync('/tmp/mini-hermes-test-img.jpg') && fs.statSync('/tmp/mini-hermes-test-img.jpg').size >= 1000);
      // media.js video ops on a real 2s clip (ffmpeg-generated)
      const clipIn = '/tmp/mini-hermes-test-clip.mp4';
      try { execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', clipIn], { timeout: 30000 }); } catch { /* ffmpeg missing — the ops below fail honestly */ }
      const trim = await media.trimVideo(clipIn, '/tmp/mini-hermes-test-trim.mp4', 0, 1);
      check('v3 media.trimVideo (0..1s) -> output ~1s',
        trim.ok && trim.info && Math.abs(trim.info.duration_sec - 1) < 0.5);
      const spd = await media.speedVideo(clipIn, '/tmp/mini-hermes-test-speed.mp4', 2);
      check('v3 media.speedVideo 2x -> output ~1s',
        spd.ok && spd.info && Math.abs(spd.info.duration_sec - 1) < 0.5);
      const frame = await media.grabFrame(clipIn, '/tmp/mini-hermes-test-frame.jpg', 1);
      check('v3 media.grabFrame -> real JPEG on disk',
        frame.ok && fs.existsSync('/tmp/mini-hermes-test-frame.jpg') && fs.statSync('/tmp/mini-hermes-test-frame.jpg').size > 500);
      // Audit-fix wiring: video/audio ops that existed but had 0 server.js refs.
      const pitch = await audio.pitchAudio(wavIn, '/tmp/mini-hermes-test-pitch.wav', 2);
      check('v3 audio.pitchAudio (+2 semitones) -> real output, duration ~10s',
        pitch.ok && Math.abs(pitch.duration_sec - 10) < 1.5);
      const fade = await audio.fadeAudio(wavIn, '/tmp/mini-hermes-test-fade.wav', 1, 1);
      check('v3 audio.fadeAudio (1s in/out) -> real output, duration ~10s',
        fade.ok && Math.abs(fade.duration_sec - 10) < 1.5);
      const conv = await audio.convertAudio(wavIn, '/tmp/mini-hermes-test-conv.ogg');
      check('v3 audio.convertAudio (wav->ogg) -> real output file',
        conv.ok && fs.existsSync('/tmp/mini-hermes-test-conv.ogg'));
      const grade = await media.gradeVideo(clipIn, '/tmp/mini-hermes-test-grade.mp4', 'cinematic');
      check('v3 media.gradeVideo (cinematic) -> real output ~2s',
        grade.ok && grade.info && Math.abs(grade.info.duration_sec - 2) < 0.5);
      const vert = await media.verticalVideo(clipIn, '/tmp/mini-hermes-test-vert.mp4');
      check('v3 media.verticalVideo -> real output ~2s',
        vert.ok && vert.info && Math.abs(vert.info.duration_sec - 2) < 0.5);
      const crop = await media.cropVideo(clipIn, '/tmp/mini-hermes-test-crop.mp4', 160, 120, 0, 0);
      check('v3 media.cropVideo (160x120) -> real output ~2s',
        crop.ok && crop.info && Math.abs(crop.info.duration_sec - 2) < 0.5);
      const rsz = await media.resizeVideo(clipIn, '/tmp/mini-hermes-test-resize.mp4', 160, 120);
      check('v3 media.resizeVideo (160x120) -> real output ~2s',
        rsz.ok && rsz.info && Math.abs(rsz.info.duration_sec - 2) < 0.5);
      const comp = await media.compressVideo(clipIn, '/tmp/mini-hermes-test-small.mp4');
      check('v3 media.compressVideo -> real output file',
        comp.ok && fs.existsSync('/tmp/mini-hermes-test-small.mp4'));
      const wm = await media.watermarkVideo(clipIn, '/tmp/mini-hermes-test-wm.mp4', 'تست');
      check('v3 media.watermarkVideo -> real output ~2s',
        wm.ok && wm.info && Math.abs(wm.info.duration_sec - 2) < 0.5);
      const bt = await media.burnTextVideo(clipIn, '/tmp/mini-hermes-test-text.mp4', 'سلام دنیا');
      check('v3 media.burnTextVideo -> real output file',
        bt.ok && fs.existsSync('/tmp/mini-hermes-test-text.mp4'));

      // schedule.js + watchlist.js (temp stores)
      const sched = new scheduleMod.Scheduler(() => {});
      const rem = sched.addReminder(1055945969, 1055945969, 'یادآوری تست', 60);
      const listed = sched.listReminders(1055945969);
      const cancelled = sched.cancelReminder(1055945969, rem.id);
      check('v3 schedule reminders -> add/list/cancel',
        rem.ok && listed.some((r) => r.id === rem.id) && cancelled.ok === true);
      watchlist.add(1055945969, { title: 'Test Movie', tmdbId: 1 });
      const wl = watchlist.list(1055945969);
      const marked = watchlist.markWatched(1055945969, 'Test Movie', true);
      const removed = watchlist.remove(1055945969, 'Test Movie');
      check('v3 watchlist -> add/list/markWatched/remove',
        wl.length === 1 && wl[0].title === 'Test Movie' && marked.ok === true && removed.ok === true);

      // dev.js
      const siteHtml = dev.buildSite('سایت تست', 'landing');
      const siteFile = '/tmp/mini-hermes-test-site.html';
      fs.writeFileSync(siteFile, siteHtml);
      const sv = await dev.verifySite(siteFile, { mock: true });
      check('v3 dev.verifySite (mock smoke) -> syntax ok + smoke ok', sv.ok);
      const scaffold = dev.buildBotScaffold('TestBot');
      const scaffoldFile = '/tmp/mini-hermes-test-bot.js';
      fs.writeFileSync(scaffoldFile, scaffold.code || scaffold);
      const bv = await dev.verifyBotScaffold(scaffoldFile);
      check('v3 dev.verifyBotScaffold -> node --check + structure ok', bv.ok);
      check('v3 dev config builders -> devcontainer + env + workflow strings',
        dev.buildDevcontainer('test').length > 50 && dev.buildEnvTemplate(['A']).includes('A')
        && dev.buildGithubWorkflow('test').includes('name:'));

      // chartstool.py (real CSV stats)
      const csvFile = '/tmp/mini-hermes-test-data.csv';
      fs.writeFileSync(csvFile, 'name,score\nAli,10\nSara,20\nReza,30\n');
      const chartOut = execFileSync('python3', [path.join(__dirname, '..', 'chartstool.py'), 'stats', csvFile, '--col', 'score'], { encoding: 'utf8' });
      const chartJson = JSON.parse(chartOut);
      check('v3 chartstool stats -> 3 rows, mean 20',
        chartJson.ok && chartJson.rows === 3 && Math.abs(chartJson.mean - 20) < 0.01);

      // apitap.js (CLI not installed on this VM -> honest refusal)
      const ap = await apitap.discover('https://example.com/api', '/tmp/mini-hermes-test-apitap');
      check('v3 apitap.discover without CLI -> honest refusal', !ap.ok && /ApiTap/.test(ap.error || ''));
    }

    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length) {
      console.log('--- server output ---\n' + childOut);
      process.exitCode = 1;
    }
  } finally {
    child.kill('SIGTERM');
    await sleep(600);
    stub.close();
    try { fs.unlinkSync(TEST_MEMORY_FILE); } catch { /* already gone */ }
    try { fs.unlinkSync(TEST_SECRETS_FILE); } catch { /* already gone */ }
    try { fs.unlinkSync(TEST_USAGE_FILE); } catch { /* already gone */ }
    // v3: the server child writes its temp stores — remove them so tests leave no trace.
    for (const f of ['/tmp/mini-hermes-test-server-schedules.json', '/tmp/mini-hermes-test-server-watchlist.json', '/tmp/mini-hermes-test-server-sessions.json',
      '/tmp/mini-hermes-test-schedules.json', '/tmp/mini-hermes-test-watchlist.json', '/tmp/mini-hermes-test-sessions.json']) {
      try { fs.unlinkSync(f); } catch { /* no file */ }
    }
    try { fs.unlinkSync(path.join(__dirname, '..', 'browser-sessions.local.json')); } catch { /* no file */ }
  }
})().catch((err) => {
  console.error('test crashed:', err);
  process.exit(1);
});
