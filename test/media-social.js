// test/media-social.js — v6.3 media + social section tests (standalone).
// Run: node test/media-social.js   (exit 0 = all pass; SKIP = honest skip)
// (a) transform.js for real on this VM: ffmpeg video ops (convert/
//     crop/resize/compress/trim/extract-audio/thumbnail), ffmpeg audio
//     ops (convert/trim/compress/volume), Pillow image ops (convert/
//     crop/resize/compress/thumbnail), metadata read (ffprobe).
// (b) downloads.js routing (pure) + mocked-exec yt-dlp/spotdl downloads.
// (c) create.js for real: GIF (palettegen; gifsicle -O3 when present),
//     static webp + video webm stickers, title card, tone/loop/song;
//     .tgs + AI video + AI song refuse plainly.
// (d) create.generateImage with mocked fetch: success + 402 retry
//     (retryWaitMs=10 so the test does not stall 60 s).
// (e) social-watch.js: watch store + baseline/change diff with a
//     mocked Instagram fetch; scrapePage with the mock browser driver.
// (f) social-actions.js guards: writes refuse without allowlist /
//     without confirmation; Threads like refuses plainly.
// (g) platforms.js: matrix completeness, Reddit mocked search,
//     WhatsApp prepared status, LinkedIn unavailable, Shazam honesty.
// (h) skills.js integration: runSkill for the rewired skills +
//     coverage still in sync with disk.
// (i) livetv.js (see below).
// (j) charts.js: real matplotlib bar/line/pie/trend charts with
//     Persian run-split RTL labels, Pillow stats cards, runSkill
//     wiring for data-analysis-charts.
// (k) file-ops.js: real rename (single + batch + dryRun), format
//     conversion via transform, video frames + contact sheet
//     (ffmpeg), zip/tar extraction, 7z honest refusal (no 7z on
//     this VM), PDF image/text extraction (poppler), embedded files
//     from docx (python-docx fixture), shareFileAsLink honest
//     no-route / no-rclone refusals, runSkill wiring.
// (l) Approval gate (user order 2026-12-02 00:20): consequential
//     actions propose first (needsApproval, nothing runs) and execute
//     exactly once on approved:true + approvalId; replay / expired /
//     foreign approvals are refused by name. Read-only actions stay
//     ungated. Progress adapter: runSkill onProgress({phase,label})
//     reaches file-ops long jobs.
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

process.env.SOCIAL_WATCH_FILE = path.join(os.tmpdir(), 'mini-hermes-test-social-watch.json');
process.env.LIVETV_FILE = path.join(os.tmpdir(), 'mini-hermes-test-livetv.json');
try { fs.unlinkSync(process.env.LIVETV_FILE); } catch { /* no file yet */ }
process.env.BROWSER_DRIVER = 'mock';
process.env.MINI_HERMES_TEST_MOCKS = '1';
try { fs.unlinkSync(process.env.SOCIAL_WATCH_FILE); } catch { /* no file yet */ }

const transform = require('../transform');
const downloads = require('../downloads');
const create = require('../create');
const socialWatch = require('../social-watch');
const socialActions = require('../social-actions');
const platforms = require('../platforms');
const livetv = require('../livetv');
const charts = require('../charts');
const fileOps = require('../file-ops');
const tempApproval = require('../temp-approval');
const skills = require('../skills');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-hermes-media-social-'));
const VID = path.join(TMP, 'test.mp4');
const IMG = path.join(TMP, 'test.png');
const AUD = path.join(TMP, 'test.wav');
const IMG2 = path.join(TMP, 'test2.png');

let pass = 0, fail = 0, skipped = 0;
async function check(name, fn) {
  try { await fn(); pass++; console.log(`  ok - ${name}`); }
  catch (err) { fail++; console.log(`FAIL - ${name}: ${err.message}`); }
}
function skip(name, why) { skipped++; console.log(`SKIP - ${name}: ${why}`); }

function makeFixtures() {
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:duration=4:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', VID]);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=3', AUD]);
  // Smooth blue video: compresses well, so CRF 32 must shrink it.
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:d=4:r=25', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(TMP, 'smooth.mp4')]);
  const py = `
from PIL import Image
import random
Image.new('RGB', (800, 600), (200, 30, 30)).save(${JSON.stringify(IMG)})
Image.new('RGB', (640, 480), (30, 60, 200)).save(${JSON.stringify(IMG2)})
# Noisy photo-like image: PNG is big, JPEG q40 must shrink it.
random.seed(7)
im = Image.new('RGB', (800, 600))
px = im.load()
for y in range(600):
    for x in range(800):
        px[x, y] = (random.randrange(256), random.randrange(256), random.randrange(256))
im.save(${JSON.stringify(path.join(TMP, 'noisy.png'))})
print('png ok')
`;
  execFileSync('python3', ['-c', py]);
}

function mockFetchJson(body, status = 200) {
  return async () => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body), json: async () => body });
}

(async () => {
  console.log('== fixtures ==');
  makeFixtures();
  assert.ok(fs.existsSync(VID) && fs.existsSync(IMG) && fs.existsSync(AUD));

  console.log('== (a) transform.js (real ffmpeg + Pillow) ==');
  await check('convertVideo mp4->mkv', async () => {
    const r = await transform.convertVideo(VID, path.join(TMP, 'c.mkv'));
    assert.ok(r.ok, r.error); assert.ok(fs.existsSync(r.out));
  });
  await check('cropVideo 160x120', async () => {
    const r = await transform.cropVideo(VID, path.join(TMP, 'crop.mp4'), 160, 120, 10, 10);
    assert.ok(r.ok, r.error); assert.strictEqual(r.info.width, 160);
  });
  await check('resizeVideo aspect lock (w=160)', async () => {
    const r = await transform.resizeVideo(VID, path.join(TMP, 'rs.mp4'), 160, null);
    assert.ok(r.ok, r.error); assert.strictEqual(r.info.width, 160); assert.strictEqual(r.info.height, 120);
  });
  await check('compressVideo low preset smaller than high preset (same source)', async () => {
    const smooth = path.join(TMP, 'smooth.mp4');
    const low = await transform.compressVideo(smooth, path.join(TMP, 'comp-low.mp4'), 'low');
    const high = await transform.compressVideo(smooth, path.join(TMP, 'comp-high.mp4'), 'high');
    assert.ok(low.ok && high.ok, low.error || high.error);
    assert.ok(fs.statSync(low.out).size < fs.statSync(high.out).size, 'crf 32 output must be smaller than crf 23 output');
    assert.ok(Math.abs(low.info.duration_sec - 4) < 0.6);
  });
  await check('trimVideo 2s', async () => {
    const r = await transform.trimVideo(VID, path.join(TMP, 'trim.mp4'), 1, 2);
    assert.ok(r.ok, r.error); assert.ok(Math.abs(r.info.duration_sec - 2) < 0.6);
  });
  await check('extractAudio mp3', async () => {
    const r = await transform.extractAudio(VID, path.join(TMP, 'ex.mp3'));
    assert.ok(r.ok, r.error); assert.ok(fs.existsSync(r.out));
  });
  await check('convertAudio wav->mp3', async () => {
    const r = await transform.convertAudio(AUD, path.join(TMP, 'c.mp3'));
    assert.ok(r.ok, r.error);
  });
  await check('trimAudio 1s', async () => {
    const r = await transform.trimAudio(AUD, path.join(TMP, 'ta.wav'), 1, 1);
    assert.ok(r.ok, r.error); assert.ok(Math.abs(r.info.duration_sec - 1) < 0.3);
  });
  await check('compressAudio 64k', async () => {
    const r = await transform.compressAudio(AUD, path.join(TMP, 'ca.mp3'), '64k');
    assert.ok(r.ok, r.error);
  });
  await check('setVolume +6dB', async () => {
    const r = await transform.setVolume(AUD, path.join(TMP, 'vol.wav'), { db: 6 });
    assert.ok(r.ok, r.error);
  });
  await check('setVolume loudnorm', async () => {
    const r = await transform.setVolume(AUD, path.join(TMP, 'ln.wav'), { loudnorm: true });
    assert.ok(r.ok, r.error);
  });
  await check('readMetadata ffprobe fields', async () => {
    const r = await transform.readMetadata(VID);
    assert.ok(r.ok); assert.ok(r.ffprobe.duration_sec > 0); assert.strictEqual(r.ffprobe.width, 320);
  });
  await check('makeThumbnail jpg', async () => {
    const r = await transform.makeThumbnail(VID, path.join(TMP, 'thumb.jpg'), 1, 320);
    assert.ok(r.ok, r.error); assert.ok(fs.existsSync(r.out));
  });
  await check('convertImage png->jpg', async () => {
    const r = await transform.convertImage(IMG, path.join(TMP, 'c.jpg'));
    assert.ok(r.ok, r.error);
  });
  await check('cropImage box', async () => {
    const r = await transform.cropImage(IMG, path.join(TMP, 'ci.png'), [100, 100, 500, 400]);
    assert.ok(r.ok, r.error);
  });
  await check('resizeImage aspect lock (w=400)', async () => {
    const r = await transform.resizeImage(IMG, path.join(TMP, 'ri.png'), 400, null);
    assert.ok(r.ok, r.error);
  });
  await check('compressImage quality 40 smaller (noisy source)', async () => {
    const noisy = path.join(TMP, 'noisy.png');
    const r = await transform.compressImage(noisy, path.join(TMP, 'ci.jpg'), 40);
    assert.ok(r.ok, r.error); assert.ok(fs.statSync(r.out).size < fs.statSync(noisy).size);
  });
  await check('makeImageThumbnail', async () => {
    const r = await transform.makeImageThumbnail(IMG, path.join(TMP, 'ith.jpg'), 100);
    assert.ok(r.ok, r.error);
  });
  await check('transform missing file refuses', async () => {
    const r = await transform.convertVideo('/nonexistent/x.mp4', path.join(TMP, 'no.mp4'));
    assert.ok(!r.ok && /پیدا نشد/.test(r.error));
  });

  console.log('== (b) downloads.js routing + mocked exec ==');
  await check('routeFor spotify->spotdl, youtube->yt-dlp', async () => {
    assert.strictEqual(downloads.routeFor('https://open.spotify.com/track/abc').tool, 'spotdl');
    assert.strictEqual(downloads.routeFor('https://www.youtube.com/watch?v=x').tool, 'yt-dlp');
    assert.strictEqual(downloads.routeFor('https://www.instagram.com/p/x/').tool, 'yt-dlp');
    assert.ok(!downloads.routeFor('not a url').ok);
  });
  const mockDlExec = (cmd, args) => {
    const oi = args.indexOf('-o');
    const outDir = oi >= 0 ? path.dirname(args[oi + 1]) : TMP;
    const f = path.join(outDir, 'mock-video.mp4');
    fs.writeFileSync(f, Buffer.alloc(5000, 1));
    return Promise.resolve({ err: null, stdout: '', stderr: '' });
  };
  await check('downloadAny mocked yt-dlp verifies file', async () => {
    const dir = path.join(TMP, 'dl1'); fs.mkdirSync(dir, { recursive: true });
    const r = await downloads.downloadAny('https://www.youtube.com/watch?v=x', dir, { execFn: mockDlExec });
    assert.ok(r.ok, r.error); assert.ok(fs.existsSync(r.out));
  });
  await check('downloadSpotify mocked spotdl verifies file', async () => {
    const dir = path.join(TMP, 'dl2'); fs.mkdirSync(dir, { recursive: true });
    const mockSpot = async (cmd, args) => { fs.writeFileSync(path.join(dir, 'song.mp3'), Buffer.alloc(3000, 2)); return { err: null, stdout: '', stderr: '' }; };
    const r = await downloads.downloadSpotify('https://open.spotify.com/track/abc', dir, { execFn: mockSpot });
    assert.ok(r.ok, r.error);
  });
  await check('searchVideo mocked yt-dlp parses -j lines', async () => {
    const mockSearch = async () => ({ err: null, stdout: '{"title":"T1","webpage_url":"https://x/1","duration":120,"uploader":"U","view_count":5}\n{"title":"T2","webpage_url":"https://x/2","duration":60}\n', stderr: '' });
    const r = await downloads.searchVideo('cats', 'youtube', { count: 2, execFn: mockSearch });
    assert.ok(r.ok, r.error); assert.strictEqual(r.results.length, 2); assert.strictEqual(r.results[0].title, 'T1');
  });

  console.log('== (c) create.js (real ffmpeg) ==');
  await check('makeGif from video (palettegen)', async () => {
    const r = await create.makeGif(VID, path.join(TMP, 'g.gif'), { isVideo: true });
    assert.ok(r.ok, r.error); assert.ok(fs.existsSync(r.out));
    assert.strictEqual(r.trimmed, false); // 4 s video, under the 10 s cap
  });
  await check('makeStaticSticker 512 webp', async () => {
    const r = await create.makeStaticSticker(IMG, path.join(TMP, 's.webp'));
    assert.ok(r.ok, r.error); assert.strictEqual(r.format, 'webp');
  });
  await check('makeVideoSticker webm VP9 <=3s', async () => {
    const r = await create.makeVideoSticker(VID, path.join(TMP, 's.webm'));
    if (!r.ok && /Unknown encoder|libvpx/i.test(r.error || '')) { skip('makeVideoSticker', 'libvpx-vp9 encoder missing in this ffmpeg build'); return; }
    assert.ok(r.ok, r.error); assert.strictEqual(r.format, 'webm'); assert.strictEqual(r.trimmed, true);
  });
  await check('makeTitleCard Persian text', async () => {
    const r = await create.makeTitleCard('سلام دنیا', path.join(TMP, 'title.mp4'), { durationSec: 2 });
    assert.ok(r.ok, r.error); assert.ok(fs.existsSync(r.out));
  });
  await check('makeSlideshow from 2 images', async () => {
    const r = await create.makeSlideshow([IMG, IMG2], null, path.join(TMP, 'slide.mp4'), 1);
    assert.ok(r.ok, r.error);
  });
  await check('makeTone 440Hz 2s + fade', async () => {
    const r = await create.makeTone(path.join(TMP, 'tone.wav'), { freq: 440, durationSec: 2, fadeInSec: 0.2, fadeOutSec: 0.2 });
    assert.ok(r.ok, r.error); assert.ok(Math.abs(r.duration_sec - 2) < 0.3);
  });
  await check('makeLoop x2 doubles duration', async () => {
    const r = await create.makeLoop(AUD, path.join(TMP, 'loop.wav'), 2);
    assert.ok(r.ok, r.error); assert.ok(Math.abs(r.info.duration_sec - 6) < 0.4);
  });
  await check('assembleSong mixes 2 parts', async () => {
    const r = await create.assembleSong([AUD, AUD], path.join(TMP, 'song.wav'), { fadeOutSec: 0.5 });
    assert.ok(r.ok, r.error); assert.strictEqual(r.parts, 2);
  });
  await check('makeTgsSticker refuses plainly', async () => {
    const r = create.makeTgsSticker();
    assert.ok(!r.ok && /\.tgs/.test(r.error) && /webp/.test(r.error));
  });
  await check('makeAiVideo / makeAiSong refuse plainly', async () => {
    assert.ok(!create.makeAiVideo().ok && /۴۰۳/.test(create.makeAiVideo().error));
    assert.ok(!create.makeAiSong().ok && /Suno/.test(create.makeAiSong().error));
  });

  console.log('== (d) generateImage mocked fetch ==');
  await check('generateImage success verifies file', async () => {
    const fakePng = async () => ({ ok: true, status: 200, arrayBuffer: async () => Buffer.alloc(5000, 7).buffer.slice(0, 5000) });
    const r = await create.generateImage('a red cat', path.join(TMP, 'gen.jpg'), { fetchImpl: fakePng });
    assert.ok(r.ok, r.error); assert.ok(fs.statSync(r.out).size >= 1000);
  });
  await check('generateImage 402 then retry succeeds', async () => {
    let n = 0;
    const flaky = async () => { n++; if (n === 1) return { ok: false, status: 402, arrayBuffer: async () => Buffer.alloc(0) }; return { ok: true, status: 200, arrayBuffer: async () => Buffer.alloc(5000, 8).buffer.slice(0, 5000) }; };
    const r = await create.generateImage('a blue dog', path.join(TMP, 'gen2.jpg'), { fetchImpl: flaky, retryWaitMs: 10 });
    assert.ok(r.ok, r.error); assert.strictEqual(r.retriedAfter402, true); assert.strictEqual(n, 2);
  });

  console.log('== (e) social-watch.js ==');
  await check('addWatch/list/remove', async () => {
    const a = socialWatch.addWatch(123, 'profile', 'instagram:someuser', 'test');
    assert.ok(a.ok, a.error);
    assert.strictEqual(socialWatch.listWatches(123).length, 1);
    const dup = socialWatch.addWatch(123, 'profile', 'instagram:someuser');
    assert.ok(!dup.ok);
    assert.ok(socialWatch.removeWatch(123, a.watch.id).ok);
    assert.strictEqual(socialWatch.listWatches(123).length, 0);
  });
  await check('checkWatch baseline then change (mocked IG)', async () => {
    const w = socialWatch.addWatch(123, 'profile', 'instagram:mockuser');
    assert.ok(w.ok, w.error);
    const igBody = (followers) => ({ data: { user: { username: 'mockuser', full_name: '', biography: '', edge_followed_by: { count: followers }, edge_follow: { count: 5 }, edge_owner_to_timeline_media: { count: 3, edges: [] }, is_private: false, is_verified: false } } });
    const first = await socialWatch.checkWatch(123, w.watch.id, { force: true, fetchImpl: mockFetchJson(igBody(10)) });
    assert.ok(first.ok, first.error); assert.strictEqual(first.kind, 'baseline');
    const second = await socialWatch.checkWatch(123, w.watch.id, { force: true, fetchImpl: mockFetchJson(igBody(12)) });
    assert.ok(second.ok, second.error); assert.strictEqual(second.changed, true);
    socialWatch.removeWatch(123, w.watch.id);
  });
  await check('scrapePage mock browser + robots allow', async () => {
    const robotsFetch = async () => ({ ok: true, status: 200, text: async () => 'User-agent: *\nDisallow:\n' });
    const r = await socialWatch.scrapePage('https://example.com/page', { fetchImpl: robotsFetch });
    assert.ok(r.ok, r.error); assert.strictEqual(r.title, 'Mock Page');
  });
  await check('robotsAllows blocks disallowed path', async () => {
    const robotsFetch = async () => ({ ok: true, status: 200, text: async () => 'User-agent: *\nDisallow: /private/\n' });
    const r = await socialWatch.robotsAllows('https://example.com/private/x', robotsFetch);
    assert.strictEqual(r.allowed, false);
  });

  console.log('== (f) social-actions.js guards ==');
  await check('write without allowlist refuses', async () => {
    const r = await socialActions.threadsPublish(999, 'hello', { confirmed: true, allowedUserIds: [111] });
    assert.ok(!r.ok && r.refused);
  });
  await check('write without confirmation refuses', async () => {
    const r = await socialActions.threadsPublish(111, 'hello', { confirmed: false, allowedUserIds: [111] });
    assert.ok(!r.ok && r.refused);
  });
  await check('threadsLike refuses plainly (no CLI verb)', async () => {
    const r = await socialActions.threadsLike();
    assert.ok(!r.ok && /لایک/.test(r.error));
  });
  await check('resolveAccount empty accounts -> notConnected', async () => {
    const mockExec = async () => ({ err: null, stdout: JSON.stringify({ accounts: [] }), stderr: '' });
    const r = await socialActions.resolveAccount('threads', { execFn: mockExec });
    assert.ok(!r.ok && r.notConnected);
  });

  console.log('== (g) platforms.js ==');
  await check('matrix has all 19 platforms with statuses', async () => {
    const list = platforms.listPlatforms();
    assert.strictEqual(list.length, 19);
    for (const p of list) assert.ok(['working', 'partial', 'prepared', 'unavailable'].includes(p.status), p.platform);
    assert.strictEqual(platforms.platformCapabilities('linkedin').status, 'unavailable');
    assert.strictEqual(platforms.platformCapabilities('whatsapp').status, 'prepared');
  });
  await check('redditSearch mocked JSON', async () => {
    const body = { data: { children: [{ data: { title: 'Hello', subreddit: 'test', author: 'u1', score: 42, num_comments: 3, url: 'https://x', permalink: '/r/test/1', created_utc: 1700000000 } }] } };
    const r = await platforms.redditSearch('hello', mockFetchJson(body));
    assert.ok(r.ok, r.error); assert.strictEqual(r.posts[0].title, 'Hello'); assert.strictEqual(r.posts[0].score, 42);
  });
  await check('whatsappStatus prepared, no number provisioned', async () => {
    const r = platforms.whatsappStatus();
    assert.strictEqual(r.status, 'prepared'); assert.ok(/شماره/.test(r.note));
  });
  await check('platformSearch linkedin unavailable', async () => {
    const r = await platforms.platformSearch('linkedin', 'x');
    assert.ok(!r.ok && r.status === 'unavailable');
  });
  await check('shazamIdentify without file is honest about AudD', async () => {
    const r = await platforms.shazamIdentify('/nonexistent/song.mp3');
    assert.ok(!r.ok && /AUDD/.test(r.error)); assert.ok(r.shazam && r.shazam.available === false);
  });

  console.log('== (h) skills.js integration ==');
  await check('runSkill media-editing trim (real ffmpeg)', async () => {
    const out = path.join(TMP, 'skill-trim.mp4');
    const r = await skills.runSkill('media-editing', { file: VID, outFile: out, startSec: 0, durSec: 1 }, { userId: 1, outDir: TMP });
    assert.ok(r.ok, r.error); assert.ok(fs.existsSync(out));
  });
  await check('runSkill video-convert-trim-compress compress', async () => {
    const r = await skills.runSkill('video-convert-trim-compress', { file: VID, action: 'compress', preset: 'low', outFile: path.join(TMP, 'skill-comp.mp4') }, { userId: 1, outDir: TMP });
    assert.ok(r.ok, r.error);
  });
  await check('runSkill sticker-gif-maker tgs refuses', async () => {
    const r = await skills.runSkill('sticker-gif-maker', { action: 'tgs', file: IMG }, { userId: 1, outDir: TMP });
    assert.ok(!r.ok && /\.tgs/.test(r.error));
  });
  await check('runSkill sticker-gif-maker sticker webp', async () => {
    const r = await skills.runSkill('sticker-gif-maker', { action: 'sticker', file: IMG, outFile: path.join(TMP, 'skill-st.webp') }, { userId: 1, outDir: TMP });
    assert.ok(r.ok, r.error);
  });
  await check('runSkill page-watcher add/list', async () => {
    const a = await skills.runSkill('page-watcher', { action: 'add', kind: 'profile', target: 'instagram:skilluser' }, { userId: 7, outDir: TMP });
    assert.ok(a.ok, a.error);
    const l = await skills.runSkill('page-watcher', { action: 'list' }, { userId: 7, outDir: TMP });
    assert.ok(l.ok && l.watches.length >= 1);
  });
  await check('runSkill other-social reddit (mocked)', async () => {
    const body = { data: { children: [{ data: { title: 'R1', subreddit: 'a', author: 'u', score: 1, num_comments: 0, url: 'https://x', permalink: '/r/a/1', created_utc: 1700000000 } }] } };
    const r = await skills.runSkill('other-social', { platform: 'reddit', query: 'test' }, { userId: 1, outDir: TMP, fetchImpl: mockFetchJson(body) });
    assert.ok(r.ok, r.error); assert.strictEqual(r.posts[0].title, 'R1');
  });
  await check('runSkill song-identification-music shazam honest', async () => {
    const r = await skills.runSkill('song-identification-music', { action: 'shazam', file: '/nonexistent/s.mp3' }, { userId: 1, outDir: TMP });
    assert.ok(!r.ok && /AUDD/.test(r.error));
  });
  await check('coverage: my skills wired, no extras (drift reported, not failed)', async () => {
    const v = skills.verifyCoverageAgainstDisk();
    assert.ok(!v.extraEntries.length, `extra=${v.extraEntries}`);
    const mine = ['media-editing', 'video-convert-trim-compress', 'video-download-yt-dlp', 'youtube', 'tiktok', 'soundcloud', 'spotify', 'instagram', 'instagram-page-monitoring', 'page-watcher', 'web-extraction-scraper', 'sticker-gif-maker', 'pollinations-image-generation', 'photo-slideshow-music', 'thumbnails', 'other-social', 'x-twitter', 'pinterest', 'song-identification-music', 'data-analysis-charts', 'livetv', 'file-operations'];
    assert.ok(mine.every((n) => !v.missingEntries.includes(n)), `my skills missing from coverage: ${mine.filter((n) => v.missingEntries.includes(n))}`);
    const l = skills.listSkills();
    assert.ok(mine.every((n) => l.skills.some((s) => s.name === n && s.status === 'wired')));
    assert.ok(l.skills.some((s) => s.name === 'livetv' && s.status === 'wired'));
    // Drift note (not a failure): other workers added skill files
    // without COVERAGE entries yet — their owners wire them.
    console.log(`    (coverage drift: ${v.missingEntries.length} files without entries: ${v.missingEntries.join(', ') || 'none'})`);
  });

  console.log('== (i) livetv.js ==');
  const SAMPLE_M3U = `#EXTM3U
#EXTINF:-1 tvg-id="IRIB-TV1.ir" tvg-logo="https://example.com/1.png" group-title="General",IRIB TV1
https://example.com/irib1.m3u8
#EXTINF:-1 tvg-id="PressTV.ir" tvg-logo="" group-title="News",Press TV
https://example.com/presstv.m3u8
#EXTINF:-1 tvg-id="Varzesh.ir" group-title="Sports",Varzesh TV
https://example.com/varzesh.m3u8
`;
  await check('parseM3U parses attrs + urls', async () => {
    const chs = livetv.parseM3U(SAMPLE_M3U);
    assert.strictEqual(chs.length, 3);
    assert.strictEqual(chs[0].name, 'IRIB TV1');
    assert.strictEqual(chs[0].tvgId, 'IRIB-TV1.ir');
    assert.strictEqual(chs[1].group, 'News');
  });
  await check('refreshLists mocked fetch stores + dedupes', async () => {
    const mockFetch = async (url) => {
      if (String(url).includes('ir.m3u')) return { ok: true, status: 200, text: async () => SAMPLE_M3U };
      return { ok: false, status: 404, text: async () => '' };
    };
    const r = await livetv.refreshLists(mockFetch, { iran: 'https://iptv-org.github.io/iptv/countries/ir.m3u', all: 'https://iptv-org.github.io/iptv/index.m3u' });
    assert.ok(r.ok, r.error); assert.strictEqual(r.channels, 3);
    assert.strictEqual(r.perList.iran.channels, 3); assert.strictEqual(r.perList.all.ok, false);
  });
  await check('listChannels query + group filter', async () => {
    assert.strictEqual(livetv.listChannels('press').channels.length, 1);
    assert.strictEqual(livetv.listChannels('', { group: 'Sports' }).channels.length, 1);
    assert.strictEqual(livetv.listChannels('').total, 3);
  });
  await check('findChannel exact / ambiguous / missing', async () => {
    assert.ok(livetv.findChannel('IRIB TV1').ok);
    const amb = livetv.findChannel('TV');
    assert.ok(!amb.ok && amb.ambiguous && amb.matches.length === 3);
    assert.ok(!livetv.findChannel('NoSuchChannel').ok);
  });
  await check('checkChannel reachable playlist vs 404', async () => {
    const okFetch = async () => ({ ok: true, status: 200, text: async () => '#EXTM3U\n#EXT-X-VERSION:3\n' });
    const good = await livetv.checkChannel('IRIB TV1', okFetch);
    assert.ok(good.ok && good.reachable && good.isPlaylist);
    const badFetch = async () => ({ ok: false, status: 404, text: async () => '' });
    const bad = await livetv.checkChannel('IRIB TV1', badFetch);
    assert.ok(!bad.ok && bad.reachable === false);
  });
  await check('getEpg parses XMLTV now/next (mocked)', async () => {
    const now = new Date();
    const fmt = (d) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}00 +0000`;
    const past = new Date(now.getTime() - 3600e3), future = new Date(now.getTime() + 3600e3);
    const xml = `<tv><programme start="${fmt(past)}" stop="${fmt(future)}" channel="IRIB-TV1.ir"><title>اخبار</title><desc>خبر شب</desc></programme><programme start="${fmt(future)}" stop="${fmt(new Date(now.getTime() + 7200e3))}" channel="IRIB-TV1.ir"><title>سریال</title></programme></tv>`;
    const epgFetch = async () => ({ ok: true, status: 200, text: async () => xml });
    const r = await livetv.getEpg('IRIB-TV1.ir', epgFetch, { sources: ['https://example.com/epg.xml'] });
    assert.ok(r.ok, r.error); assert.strictEqual(r.current.title, 'اخبار'); assert.strictEqual(r.next.title, 'سریال');
  });
  await check('getEpg all sources fail -> honest failure with tried list', async () => {
    const failFetch = async () => ({ ok: false, status: 404, text: async () => '' });
    const r = await livetv.getEpg('IRIB-TV1.ir', failFetch, { sources: ['https://a.example/x.xml', 'https://b.example/y.xml'] });
    assert.ok(!r.ok && r.tried.length === 2);
  });
  await check('playChannel uses injected RTMP controller, no userbot', async () => {
    const okFetch = async () => ({ ok: true, status: 200, text: async () => '#EXTM3U\n#EXT-X-VERSION:3\n' });
    const calls = [];
    const fakeStream = { start: async (chatId, url, title) => { calls.push({ chatId, url, title }); return { ok: true, started: true }; } };
    const r = await livetv.playChannel('Press TV', 555, { fetchImpl: okFetch, stream: fakeStream });
    assert.ok(r.ok, r.error); assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].url, 'https://example.com/presstv.m3u8');
    assert.strictEqual(calls[0].chatId, 555);
  });
  await check('playChannel refuses when stream unreachable', async () => {
    const badFetch = async () => ({ ok: false, status: 404, text: async () => '' });
    const fakeStream = { start: async () => { throw new Error('must not be called'); } };
    const r = await livetv.playChannel('Press TV', 555, { fetchImpl: badFetch, stream: fakeStream });
    assert.ok(!r.ok && /جواب نمی‌دهد/.test(r.error));
  });
  await check('runSkill livetv list + refresh (mocked)', async () => {
    const l = await skills.runSkill('livetv', { action: 'list', query: 'varzesh' }, { userId: 1, outDir: TMP });
    assert.ok(l.ok && l.count === 1);
    const mockFetch = async () => ({ ok: true, status: 200, text: async () => SAMPLE_M3U });
    const r = await skills.runSkill('livetv', { action: 'refresh' }, { userId: 1, outDir: TMP, fetchImpl: mockFetch });
    assert.ok(r.ok, r.error); assert.strictEqual(r.channels, 3);
  });
  await check('disk guard: freeDiskMB reports, downloadAny mocked ok', async () => {
    const free = downloads.freeDiskMB(TMP);
    assert.ok(typeof free === 'number' && free > 0);
    const dir = path.join(TMP, 'dl3'); fs.mkdirSync(dir, { recursive: true });
    const r = await downloads.downloadAny('https://www.youtube.com/watch?v=x', dir, { execFn: mockDlExec });
    assert.ok(r.ok, r.error);
  });

  console.log('== (j) charts.js (real matplotlib + Pillow) ==');
  await check('splitRuns Persian/Latin runs', async () => {
    const runs = charts.splitRuns('فروش 2026 در تهران');
    assert.ok(runs.length >= 3);
    assert.strictEqual(runs[0].fa, true);
    assert.ok(runs.some((r) => !r.fa && /2026/.test(r.text)));
  });
  await check('makeChart bar with Persian labels', async () => {
    const out = path.join(TMP, 'chart-bar.png');
    const r = await charts.makeChart({ kind: 'bar', labels: ['فروردین', 'اردیبهشت', 'خرداد'], values: [120, 200, 150], title: 'فروش 2026', outFile: out });
    assert.ok(r.ok, r.error); assert.ok(fs.statSync(out).size > 5000);
  });
  await check('makeChart line + pie + trend', async () => {
    const line = await charts.makeChart({ kind: 'line', labels: ['A', 'B', 'C', 'D'], values: [1, 3, 2, 5], title: 'Trend test', outFile: path.join(TMP, 'chart-line.png') });
    assert.ok(line.ok, line.error);
    const pie = await charts.makeChart({ kind: 'pie', labels: ['آبی', 'قرمز'], values: [70, 30], title: 'سهم', outFile: path.join(TMP, 'chart-pie.png') });
    assert.ok(pie.ok, pie.error);
    const trend = await charts.makeChart({ kind: 'trend', labels: ['1401', '1402', '1403', '1404'], values: [10, 15, 13, 22], title: 'رشد', outFile: path.join(TMP, 'chart-trend.png') });
    assert.ok(trend.ok, trend.error);
  });
  await check('makeChart mixed Persian/Latin title renders (no tofu crash)', async () => {
    const out = path.join(TMP, 'chart-mixed.png');
    const r = await charts.makeChart({ kind: 'bar', labels: ['Jan 2026', 'Feb 2026'], values: [5, 8], title: 'گزارش Sales 2026', outFile: out });
    assert.ok(r.ok, r.error); assert.ok(fs.existsSync(out));
  });
  await check('makeChart refuses empty values / mismatched labels', async () => {
    assert.ok(!(await charts.makeChart({ kind: 'bar', labels: [], values: [], outFile: path.join(TMP, 'x.png') })).ok);
    assert.ok(!(await charts.makeChart({ kind: 'bar', labels: ['a'], values: [1, 2], outFile: path.join(TMP, 'x.png') })).ok);
  });
  await check('makeStatsGraphic Persian card', async () => {
    const out = path.join(TMP, 'stats.png');
    const r = await charts.makeStatsGraphic({ title: 'آمار فروش 1404', stats: [{ label: 'فروش کل', value: '1,250,000 تومان' }, { label: 'مشتری', value: '342 نفر' }], outFile: out });
    assert.ok(r.ok, r.error); assert.strictEqual(r.rows, 2); assert.ok(fs.statSync(out).size > 3000);
  });
  await check('runSkill data-analysis-charts chart + stats-graphic', async () => {
    const c = await skills.runSkill('data-analysis-charts', { values: [10, 20, 30], labels: ['الف', 'ب', 'ج'], kind: 'bar', title: 'تست', outFile: path.join(TMP, 'skill-chart.png') }, { userId: 1, outDir: TMP });
    assert.ok(c.ok, c.error); assert.strictEqual(c.kind, 'bar');
    const s = await skills.runSkill('data-analysis-charts', { op: 'stats-graphic', title: 'آمار', stats: [{ label: 'تعداد', value: '99' }], outFile: path.join(TMP, 'skill-stats.png') }, { userId: 1, outDir: TMP });
    assert.ok(s.ok, s.error); assert.strictEqual(s.rows, 1);
  });

  console.log('== (k) file-ops.js ==');
  const FO = path.join(TMP, 'fileops');
  fs.mkdirSync(FO, { recursive: true });
  await check('renameFile renames + verifies (dest exists, source gone)', async () => {
    const f = path.join(FO, 'old.txt'); fs.writeFileSync(f, 'hello file-ops');
    const r = await fileOps.renameFile(f, 'new.txt');
    assert.ok(r.ok, r.error); assert.ok(fs.existsSync(path.join(FO, 'new.txt')));
    assert.ok(!fs.existsSync(f)); assert.strictEqual(r.verified.bytes, 14);
    assert.ok(r.evidence && r.evidence.checked.includes('source gone'));
  });
  await check('renameFile refuses missing file / bad name / clash', async () => {
    assert.ok(!(await fileOps.renameFile(path.join(FO, 'nope.txt'), 'x.txt')).ok);
    assert.ok(!(await fileOps.renameFile(path.join(FO, 'new.txt'), 'sub/x.txt')).ok);
    fs.writeFileSync(path.join(FO, 'taken.txt'), 't');
    assert.ok(!(await fileOps.renameFile(path.join(FO, 'new.txt'), 'taken.txt')).ok);
  });
  await check('renameBatch dryRun plans, real run renames with {n} + progress', async () => {
    const d = path.join(FO, 'batch'); fs.mkdirSync(d);
    ['a.txt', 'b.txt', 'c.txt'].forEach((n) => fs.writeFileSync(path.join(d, n), n));
    const dry = await fileOps.renameBatch(d, 'photo-{n}-{date}.txt', { dryRun: true });
    assert.ok(dry.ok && dry.dryRun); assert.strictEqual(dry.plan.length, 3);
    assert.ok(dry.plan[0].to.startsWith('photo-1-')); assert.ok(fs.existsSync(path.join(d, 'a.txt')));
    const steps = [];
    const r = await fileOps.renameBatch(d, 'photo-{n}.txt', { progress: (s, p) => steps.push([s, p]) });
    assert.ok(r.ok, r.error); assert.strictEqual(r.count, 3);
    assert.ok(steps.length > 0, 'progress callback was called');
    assert.ok(fs.existsSync(path.join(d, 'photo-1.txt')) && !fs.existsSync(path.join(d, 'a.txt')));
  });
  await check('renameBatch find/replace', async () => {
    const d = path.join(FO, 'batch2'); fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, 'IMG_001.jpg'), 'x'); fs.writeFileSync(path.join(d, 'IMG_002.jpg'), 'x');
    const r = await fileOps.renameBatch(d, null, { find: 'IMG_', replace: 'pic-' });
    assert.ok(r.ok, r.error); assert.strictEqual(r.count, 2);
    assert.ok(fs.existsSync(path.join(d, 'pic-001.jpg')));
  });
  await check('convertAnyFormat video mp4->mkv + image png->jpg (verified on disk)', async () => {
    const v = await fileOps.convertAnyFormat(VID, path.join(FO, 'conv.mkv'));
    assert.ok(v.ok, v.error); assert.ok(fs.statSync(path.join(FO, 'conv.mkv')).size > 0);
    const im = await fileOps.convertAnyFormat(IMG, path.join(FO, 'conv.jpg'));
    assert.ok(im.ok, im.error); assert.ok(fs.existsSync(path.join(FO, 'conv.jpg')));
    assert.ok(!(await fileOps.convertAnyFormat(IMG, path.join(FO, 'conv.xyz'))).ok);
  });
  await check('extractFrame / extractFrames / makeContactSheet (ffmpeg, verified)', async () => {
    const f1 = await fileOps.extractFrame(VID, 0.5, path.join(FO, 'frame.jpg'));
    assert.ok(f1.ok, f1.error); assert.ok(fs.statSync(path.join(FO, 'frame.jpg')).size > 100);
    const steps = [];
    const fr = await fileOps.extractFrames(VID, [0.2, 1.0], path.join(FO, 'frames'), { progress: (s, p) => steps.push(p) });
    assert.ok(fr.ok, fr.error); assert.strictEqual(fr.count, 2); assert.ok(steps.length > 0);
    const cs = await fileOps.makeContactSheet(VID, 4, path.join(FO, 'sheet.jpg'));
    assert.ok(cs.ok, cs.error); assert.ok(fs.statSync(path.join(FO, 'sheet.jpg')).size > 100);
  });
  await check('extractArchive zip + tar.gz (real entries listed)', async () => {
    execFileSync('python3', ['-c', "import zipfile; z=zipfile.ZipFile('" + path.join(FO, 'a.zip') + "','w'); z.writestr('hello.txt','hi'); z.writestr('sub/world.txt','yo'); z.close()"]);
    const r = await fileOps.extractArchive(path.join(FO, 'a.zip'), path.join(FO, 'unzipped'));
    assert.ok(r.ok, r.error); assert.strictEqual(r.count, 2); assert.ok(r.files.includes('hello.txt'));
    execFileSync('tar', ['-czf', path.join(FO, 'a.tgz'), '-C', FO, 'unzipped/hello.txt']);
    const r2 = await fileOps.extractArchive(path.join(FO, 'a.tgz'), path.join(FO, 'untarred'));
    assert.ok(r2.ok, r2.error); assert.ok(r2.files.some((f) => f.endsWith('hello.txt')));
    assert.ok(!(await fileOps.extractArchive(path.join(FO, 'nope.zip'), path.join(FO, 'x'))).ok);
  });
  await check('extractArchive 7z refuses plainly without 7z binary', async () => {
    const tools = await fileOps.fileOpsToolsAvailable();
    if (tools['7z']) { skip('7z refusal', '7z IS present on this VM'); return; }
    execFileSync('python3', ['-c', "open('" + path.join(FO, 'a.7z') + "','wb').write(b'7z')"]);
    const r = await fileOps.extractArchive(path.join(FO, 'a.7z'), path.join(FO, 'out7z'));
    assert.ok(!r.ok); assert.ok(/7z/.test(r.error));
  });
  await check('extractImagesFromPdf + extractTextFromPdf (poppler, real PDF fixtures)', async () => {
    // PDF with an embedded image: Pillow PNG -> PDF.
    execFileSync('python3', ['-c', "from PIL import Image; Image.new('RGB',(80,60),'red').save('" + path.join(FO, 'img.pdf') + "','PDF')"]);
    const im = await fileOps.extractImagesFromPdf(path.join(FO, 'img.pdf'), path.join(FO, 'pdfimgs'));
    assert.ok(im.ok, im.error); assert.ok(im.count >= 1);
    // Minimal hand-built text PDF.
    const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>endobj\n4 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n5 0 obj<</Length 45>>stream\nBT /F1 24 Tf 50 100 Td (Hello FileOps) Tj ET\nendstream\nendobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
    fs.writeFileSync(path.join(FO, 'text.pdf'), pdf);
    const tx = await fileOps.extractTextFromPdf(path.join(FO, 'text.pdf'), path.join(FO, 'text.txt'));
    assert.ok(tx.ok, tx.error); assert.ok(fs.readFileSync(path.join(FO, 'text.txt'), 'utf8').includes('Hello FileOps'));
    const noimg = await fileOps.extractImagesFromPdf(path.join(FO, 'text.pdf'), path.join(FO, 'pdfimgs2'));
    assert.ok(!noimg.ok); assert.ok(/هیچ عکس/.test(noimg.error));
  });
  await check('extractEmbedded finds the picture inside a docx', async () => {
    execFileSync('python3', ['-c', "import docx; d=docx.Document(); d.add_picture('" + IMG + "'); d.save('" + path.join(FO, 'doc.docx') + "')"]);
    const r = await fileOps.extractEmbedded(path.join(FO, 'doc.docx'), path.join(FO, 'docmedia'));
    assert.ok(r.ok, r.error); assert.ok(r.count >= 1); assert.ok(r.files.some((f) => /\.(png|jpg|jpeg)$/i.test(f)));
    execFileSync('python3', ['-c', "import docx; docx.Document().save('" + path.join(FO, 'empty.docx') + "')"]);
    const e2 = await fileOps.extractEmbedded(path.join(FO, 'empty.docx'), path.join(FO, 'docmedia2'));
    assert.ok(!e2.ok); assert.ok(/هیچ فایل/.test(e2.error));
  });
  await check('shareFileAsLink: no route = honest refusal with alternatives; rclone absent = plain refusal', async () => {
    const f = path.join(FO, 'share.txt'); fs.writeFileSync(f, 'share me');
    const r = await fileOps.shareFileAsLink(f);
    assert.ok(!r.ok); assert.ok(Array.isArray(r.alternatives) && r.alternatives.includes('telegram-sendDocument'));
    assert.ok(r.verified && r.verified.bytes === 8);
    const tools = await fileOps.fileOpsToolsAvailable();
    if (!tools.rclone) {
      const r2 = await fileOps.shareFileAsLink(f, { remote: 'drive' });
      assert.ok(!r2.ok); assert.ok(/rclone/.test(r2.error));
    } else { skip('rclone-absent refusal', 'rclone IS present on this VM'); }
  });
  await check('saveLinkAsFile refuses a bad URL honestly (no fake file)', async () => {
    const r = await fileOps.saveLinkAsFile('not-a-url', TMP);
    assert.ok(!r.ok);
  });
  await check('fileOpsToolsAvailable reports real tool presence', async () => {
    const t = await fileOps.fileOpsToolsAvailable();
    assert.strictEqual(t.ffmpeg, true); assert.strictEqual(t.pdfimages, true);
    assert.strictEqual(t.pythonZipfile, true); assert.strictEqual(t.transform, true);
    assert.strictEqual(t.downloads, true);
  });
  await check('runSkill file-operations: rename (via approval gate) + tools + extract-archive', async () => {
    const f = path.join(FO, 'skill.txt'); fs.writeFileSync(f, 'skill test');
    const p = await skills.runSkill('file-operations', { action: 'rename', file: f, name: 'skill-renamed.txt' }, { userId: 1 });
    assert.strictEqual(p.needsApproval, true); assert.ok(fs.existsSync(f)); // gated: nothing renamed yet
    const r = await skills.runSkill('file-operations', { ...p.executeArgs, approved: true }, { userId: 1 });
    assert.ok(r.ok, r.error); assert.ok(fs.existsSync(path.join(FO, 'skill-renamed.txt')));
    const t = await skills.runSkill('file-operations', { action: 'tools' }, { userId: 1 });
    assert.ok(t && t.ffmpeg === true);
    const a = await skills.runSkill('file-operations', { action: 'extract-archive', file: path.join(FO, 'a.zip'), outDir: path.join(FO, 'skill-unzip') }, { userId: 1 });
    assert.ok(a.ok, a.error); assert.strictEqual(a.count, 2);
    const bad = await skills.runSkill('file-operations', { action: 'rename', file: path.join(FO, 'ghost.txt'), name: 'x.txt' }, { userId: 1 });
    assert.strictEqual(bad.needsApproval, true); // gated: proposal first, even for a bad file
    const badExec = await skills.runSkill('file-operations', { ...bad.executeArgs, approved: true }, { userId: 1 });
    assert.strictEqual(badExec.ok, false); assert.ok(/پیدا نشد/.test(badExec.error));
  });

  console.log('== (l) approval gate ==');
  await check('gate: instagram publish proposes, nothing runs without approval', async () => {
    const r = await skills.runSkill('instagram', { action: 'publish', file: path.join(FO, 'ig.jpg'), caption: 'test' }, { userId: 1 });
    assert.strictEqual(r.needsApproval, true); assert.ok(r.approvalId); assert.ok(r.proposalText.includes('ig.jpg'));
    assert.strictEqual(r.skill, 'instagram'); assert.strictEqual(r.executeArgs.approvalId, r.approvalId);
    assert.ok(r.expiresInSec >= 290 && r.expiresInSec <= 300);
  });
  await check('gate: instagram publish executes once on approval, replay refused', async () => {
    const p = await skills.runSkill('instagram', { action: 'publish', file: path.join(FO, 'ig.jpg'), caption: 'test' }, { userId: 1 });
    const ok = await skills.runSkill('instagram', { ...p.executeArgs, approved: true }, { userId: 1 });
    assert.strictEqual(ok.approvalConsumed, true); // executor RAN (writeGuard refused: no allowlist — gate did its job, allowlist did its job)
    assert.strictEqual(ok.ok, false); assert.ok(/allowlist/.test(ok.error));
    const replay = await skills.runSkill('instagram', { ...p.executeArgs, approved: true }, { userId: 1 });
    assert.strictEqual(replay.ok, false); assert.ok(/مصرف شده/.test(replay.error));
  });
  await check('gate: spotify save proposes; approved executes once (allowlist refuses)', async () => {
    const p = await skills.runSkill('spotify', { action: 'save', uri: 'spotify:track:xxx' }, { userId: 1 });
    assert.strictEqual(p.needsApproval, true); assert.ok(p.proposalText.includes('spotify:track:xxx'));
    const ok = await skills.runSkill('spotify', { ...p.executeArgs, approved: true }, { userId: 1 });
    assert.strictEqual(ok.approvalConsumed, true); assert.strictEqual(ok.ok, false);
  });
  await check('gate: livetv play proposes, stream NOT started without approval', async () => {
    let calls = 0;
    const mockStream = { start: async () => { calls++; return { ok: true }; } };
    const p = await skills.runSkill('livetv', { action: 'play', name: 'IRIB TV1' }, { userId: 1, stream: mockStream });
    assert.strictEqual(p.needsApproval, true); assert.strictEqual(calls, 0);
    assert.ok(p.proposalText.includes('IRIB TV1'));
  });
  await check('gate: livetv play approved runs reachability check, stream not started on 404', async () => {
    let calls = 0;
    const mockStream = { start: async () => { calls++; return { ok: true }; } };
    const badFetch = async () => ({ ok: false, status: 404, headers: { get: () => null } });
    const p = await skills.runSkill('livetv', { action: 'play', name: 'IRIB TV1' }, { userId: 1, stream: mockStream, fetchImpl: badFetch });
    const ok = await skills.runSkill('livetv', { ...p.executeArgs, approved: true }, { userId: 1, stream: mockStream, fetchImpl: badFetch });
    assert.strictEqual(ok.approvalConsumed, true); assert.strictEqual(calls, 0); // refused before streaming
    assert.strictEqual(ok.ok, false);
  });
  await check('gate: file rename proposes, file untouched; approved renames for real; replay refused', async () => {
    const f = path.join(FO, 'gate.txt'); fs.writeFileSync(f, 'gate');
    const p = await skills.runSkill('file-operations', { action: 'rename', file: f, name: 'gate2.txt' }, { userId: 1 });
    assert.strictEqual(p.needsApproval, true); assert.ok(fs.existsSync(f)); assert.ok(!fs.existsSync(path.join(FO, 'gate2.txt')));
    const ok = await skills.runSkill('file-operations', { ...p.executeArgs, approved: true }, { userId: 1 });
    assert.strictEqual(ok.approvalConsumed, true); assert.strictEqual(ok.ok, true);
    assert.ok(fs.existsSync(path.join(FO, 'gate2.txt')) && !fs.existsSync(f));
    const replay = await skills.runSkill('file-operations', { ...p.executeArgs, approved: true }, { userId: 1 });
    assert.strictEqual(replay.ok, false); assert.ok(/مصرف شده/.test(replay.error));
  });
  await check('gate: file share proposes, no upload attempted without approval', async () => {
    const f = path.join(FO, 'share2.txt'); fs.writeFileSync(f, 'x');
    const p = await skills.runSkill('file-operations', { action: 'share', file: f }, { userId: 1 });
    assert.strictEqual(p.needsApproval, true); assert.ok(p.proposalText.includes('share2.txt'));
  });
  await check('gate: expired / foreign-user / wrong-kind approvals refused', async () => {
    const p = tempApproval.propose('fileops-rename', 1, { file: 'a', name: 'b' }, { expiresInMs: 5 });
    await new Promise((r) => setTimeout(r, 15));
    const expired = await tempApproval.executeApproved('fileops-rename', p.approvalId, 1, async () => ({ ok: true }));
    assert.strictEqual(expired.ok, false); assert.ok(/گذشت/.test(expired.error));
    const p2 = tempApproval.propose('fileops-rename', 1, { file: 'a', name: 'b' });
    const foreign = await tempApproval.executeApproved('fileops-rename', p2.approvalId, 999, async () => ({ ok: true }));
    assert.strictEqual(foreign.ok, false); assert.ok(/مال تو نیست/.test(foreign.error));
    const wrongKind = await tempApproval.executeApproved('livetv-play', p2.approvalId, 1, async () => ({ ok: true }));
    assert.strictEqual(wrongKind.ok, false); assert.ok(/نه «livetv-play»/.test(wrongKind.error));
    const ghost = await tempApproval.executeApproved('fileops-rename', 'a-no-such-id', 1, async () => ({ ok: true }));
    assert.strictEqual(ghost.ok, false); assert.ok(/پیدا نشد/.test(ghost.error));
  });
  await check('gate: read-only actions need no approval (livetv list, file-ops convert)', async () => {
    const l = await skills.runSkill('livetv', { action: 'list' }, { userId: 1 });
    assert.strictEqual(l.needsApproval, undefined); assert.ok(l.ok !== false || Array.isArray(l.channels));
    const cv = await skills.runSkill('file-operations', { action: 'convert', file: IMG, outFile: path.join(FO, 'gate-conv.jpg') }, { userId: 1 });
    assert.strictEqual(cv.needsApproval, undefined); assert.ok(cv.ok, cv.error);
  });
  await check('progress adapter: runSkill onProgress reaches file-ops frames', async () => {
    const events = [];
    const r = await skills.runSkill('file-operations', { action: 'frames', file: VID, timestamps: [0.2, 0.8], outDir: path.join(FO, 'gate-frames') }, { userId: 1, outDir: TMP, onProgress: (ev) => events.push(ev) });
    assert.ok(r.ok, r.error); assert.ok(events.length > 0, 'no progress events');
    assert.strictEqual(events[0].phase, 'working'); assert.ok(typeof events[0].label === 'string');
  });

  console.log(`\nmedia-social: ${pass} passed, ${fail} failed, ${skipped} skipped`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error('FATAL', err); process.exit(1); });
