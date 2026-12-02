// test/v6.4-stream-routing.js — Mini-Hermes v6.4 stream-routing tests
// (standalone, OFFLINE; no Telegram, no network).
// Run: node test/v6.4-stream-routing.js  (exit 0 = all pass).
//
// Covers the 2026-12-02 03:34 phone-test failure: the user sent the
// rtmps key ALONE (bot asked for the file link), then sent the .mkv
// link ALONE — and got the JellyKit UNIT CONVERTER error ("جلی کیت:
// واحد ... را نمی‌شناسم") instead of the stream starting. Root
// causes, both fixed here:
//   1. ROUTING: the free-text (b2) branch only fired when the message
//      carried an rtmps URL, so a bare media link never reached
//      handleFreeTextStream (which already knew how to complete a
//      pending key+link pair). The link fell through to JellyKit.
//   2. UNIT REGEX: parseUnitRequest matched the bare URL as a
//      conversion — the "to" inside ".top" matched and digits in the
//      hostname supplied the value ("3 <host> to <path>").
// The single-message link+key path already worked and must keep
// working (regression). The separate RTMPS ingest refusal seen at
// 03:33 ("Error opening output ... Input/output error" — the group
// live stream was not running when the key was used) is NOT covered
// here; it is an ingest-side condition, not a routing bug.
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const jk = require('../jellykit');
const stream = require('../stream');

let passed = 0;
let failed = 0;
const failures = [];

async function check(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') await r;
    passed++;
    console.log(`  ok - ${name}`);
  } catch (e) {
    failed++;
    failures.push(`${name}: ${e.message}`);
    console.log(`  FAIL - ${name}: ${e.message}`);
  }
}

// The exact messages from the 2026-12-02 03:33–03:34 phone test.
const MKV_URL = 'https://bnrhd3fvb374s4bkwzxm54xf.abrtech.top/pnot/Series/The.Lord.of.the.Rings.The.Rings.of.Power/S03/The.Lord.of.the.Rings.The.Rings.of.Power.S03E07.480p.WEB-DL.Farsi.Sub.Film2Media.mkv?v=311558476723';
const RTMP_URL = 'rtmps://dc4-1.rtmp.t.me/s/3279110153:4zech2GHY_7RqPgAzH5Xbg';

(async () => {
  console.log('v6.4 stream routing — key-alone then link-alone');

  // --- (1) key-alone then link-alone completes the stream flow -------
  await check('pair: key alone is stored, link alone completes it', () => {
    const store = new Map();
    assert.strictEqual(stream.rememberStreamPart(store, 111, { rtmpUrl: RTMP_URL }), null, 'first half must wait, not complete');
    const pair = stream.rememberStreamPart(store, 111, { mediaUrl: MKV_URL });
    assert.ok(pair, 'second half must complete the pair');
    assert.strictEqual(pair.mediaUrl, MKV_URL);
    assert.strictEqual(pair.rtmpUrl, RTMP_URL);
    assert.strictEqual(store.has(111), false, 'completed pair is dropped from the store');
  });

  await check('pair: reverse order (link first, key second) also completes', () => {
    const store = new Map();
    assert.strictEqual(stream.rememberStreamPart(store, 222, { mediaUrl: MKV_URL }), null);
    const pair = stream.rememberStreamPart(store, 222, { rtmpUrl: RTMP_URL });
    assert.ok(pair && pair.mediaUrl === MKV_URL && pair.rtmpUrl === RTMP_URL);
  });

  await check('pair: pendingStreamPart sees the stored key half', () => {
    const store = new Map();
    stream.rememberStreamPart(store, 333, { rtmpUrl: RTMP_URL });
    const pending = stream.pendingStreamPart(store, 333);
    assert.ok(pending && pending.rtmpUrl === RTMP_URL && pending.mediaUrl === null);
  });

  await check('pair: a stale half (older than TTL) never combines', () => {
    const store = new Map();
    store.set(444, { mediaUrl: MKV_URL, rtmpUrl: null, at: Date.now() - stream.STREAM_PART_TTL_MS - 1000 });
    // The fresh key alone must NOT complete with the stale media half…
    assert.strictEqual(stream.rememberStreamPart(store, 444, { rtmpUrl: RTMP_URL }), null, 'stale media half must be dropped, not paired');
    // …but the fresh key half itself is legitimately stored as pending.
    const pending = stream.pendingStreamPart(store, 444);
    assert.ok(pending && pending.rtmpUrl === RTMP_URL, JSON.stringify(pending));
    assert.strictEqual(pending.mediaUrl, null, 'stale media half must not survive');
  });

  await check('routing: the link-alone message is NOT claimed by the unit converter', () => {
    // This is the exact 03:34 failure: parseJellykitRequest returned
    // { tool: 'unit-converter', value: 3, from: '<host>', to: '<path>' }.
    assert.strictEqual(jk.parseJellykitRequest(MKV_URL), null, JSON.stringify(jk.parseJellykitRequest(MKV_URL)));
  });

  await check('routing: server.js (b2) fires on a bare media link too', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const i = src.indexOf('(b2) v4.1');
    assert.ok(i >= 0, '(b2) block missing');
    const block = src.slice(i, i + 2500);
    assert.ok(block.includes('scanned.rtmpUrl || scanned.mediaUrl'), 'b2 must route on mediaUrl as well as rtmpUrl');
    assert.ok(block.includes('handleFreeTextStream'), 'b2 must reach handleFreeTextStream');
  });

  // --- (2) a bare media URL never reaches the unit converter ---------
  await check('urls: bare .mkv/.mp4/.webm links never match JellyKit', () => {
    for (const u of [
      MKV_URL,
      'https://example.com/movie.mp4',
      'https://example.com/clip.webm',
      'https://cdn.example.org/a/b/file.mkv?token=123',
    ]) assert.strictEqual(jk.parseJellykitRequest(u), null, u);
  });

  await check('urls: a bare rtmps key never matches JellyKit', () => {
    assert.strictEqual(jk.parseJellykitRequest(RTMP_URL), null);
  });

  await check('urls: a non-media link with a ".top" domain never matches', () => {
    assert.strictEqual(jk.parseJellykitRequest('https://example.top/page'), null);
  });

  // --- (3) normal unit conversions still work ------------------------
  await check('units: Persian "N unit به unit" still converts', async () => {
    const r = jk.parseJellykitRequest('۵ کیلومتر به متر چنده؟');
    assert.ok(r && r.tool === 'unit-converter', JSON.stringify(r));
    assert.strictEqual(r.args.value, 5);
    assert.strictEqual(r.args.from, 'km');
    assert.strictEqual(r.args.to, 'm');
    const out = await jk.runJellykitTool(r.tool, r.args, {});
    assert.strictEqual(out.ok, true, JSON.stringify(out));
    assert.strictEqual(out.output, '5 km = 5000 m');
  });

  await check('units: English "N unit to unit" still converts', () => {
    const r = jk.parseJellykitRequest('10 km to miles');
    assert.ok(r && r.tool === 'unit-converter', JSON.stringify(r));
    assert.strictEqual(r.args.value, 10);
    assert.strictEqual(r.args.from, 'km');
    assert.strictEqual(r.args.to, 'miles');
    const r2 = jk.parseJellykitRequest('100 متر به کیلومتر');
    assert.ok(r2 && r2.tool === 'unit-converter' && r2.args.value === 100, JSON.stringify(r2));
  });

  await check('units: QR with a URL still works (guard is unit-only)', () => {
    const r = jk.parseJellykitRequest('یه qr برای https://example.com بساز');
    assert.ok(r && r.tool === 'qr-generator', JSON.stringify(r));
    assert.strictEqual(r.args.text, 'https://example.com');
  });

  // --- (4) link+key in one message still works (regression) ----------
  await check('single message: intent + link + key parses both halves', () => {
    const r = stream.parseStreamRequest(`استریم کن ${MKV_URL} ${RTMP_URL}`);
    assert.ok(r && r.intent, JSON.stringify(r));
    assert.strictEqual(r.mediaUrl, MKV_URL);
    assert.strictEqual(r.rtmpUrl, RTMP_URL);
  });

  await check('single message: server.js (b2) still routes on the rtmp key', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const i = src.indexOf('(b2) v4.1');
    assert.ok(i >= 0);
    assert.ok(src.slice(i, i + 2500).includes('scanned.rtmpUrl'), 'rtmp routing must stay');
  });

  await check('single message: a bare link has no stream intent on its own', () => {
    // parseStreamRequest needs intent words — the (b2) scan is what
    // catches a bare link, so this must stay null (no double-route).
    assert.strictEqual(stream.parseStreamRequest(MKV_URL), null);
    assert.strictEqual(stream.parseStreamRequest(RTMP_URL), null);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) { console.log('failures:'); failures.forEach((f) => console.log(` - ${f}`)); process.exit(1); }
})();
