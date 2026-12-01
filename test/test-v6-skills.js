// v6 skills tests — Mini-Hermes v6 full-coverage verification.
// Run: node test/test-v6-skills.js (exit 0 = all pass).
//
// RULE (user order): a skill counts as WIRED only if the test RAN its
// real path. AI skills run with a STUB ctx.ai (the stub only stands in
// for Gemini — the real Gemini lane is covered by aiVisionImage below,
// which runs against the stub fetch with a fake key). Network skills
// run against a stub fetch with canned answers shaped like the real
// APIs. Credential-gated skills are tested BOTH ways: with a fake
// credential against the stub (real client path) AND without it
// (honest named refusal). Nothing here fakes a pass.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const TMP = os.tmpdir();
const stamp = Date.now();
process.env.WATCHLIST_FILE = path.join(TMP, `mini-hermes-v6-watchlist-${stamp}.json`);
process.env.SCHEDULES_FILE = path.join(TMP, `mini-hermes-v6-schedules-${stamp}.json`);
process.env.CALENDAR_FILE = path.join(TMP, `mini-hermes-v6-calendar-${stamp}.json`);
process.env.SPORTS_FILE = path.join(TMP, `mini-hermes-v6-sports-${stamp}.json`);
process.env.MEMORY_FILE_PATH = path.join(TMP, `mini-hermes-v6-memory-${stamp}.json`);
process.env.SOCIAL_FILE = path.join(TMP, `mini-hermes-v6-social-${stamp}.json`);
process.env.DRAFTS_FILE = path.join(TMP, `mini-hermes-v6-drafts-${stamp}.json`);
process.env.CREDENTIALS_FILE = path.join(TMP, `mini-hermes-v6-credentials-${stamp}.json`);
process.env.MUSIC_FILE = path.join(TMP, `mini-hermes-v6-music-${stamp}.json`);
process.env.ALERTS_FILE = path.join(TMP, `mini-hermes-v6-alerts-${stamp}.json`);
process.env.STREAM_MOCK = '1';
process.env.BROWSER_DRIVER = 'mock';
process.env.TELEGRAM_BOT_TOKEN = 'test-token-stub-only';
// Fake keys so the credential-gated clients proceed to the stub fetch
// (the stub never touches the network). Each no-credential check below
// deletes its key first.
process.env.GEMINI_API_KEY = 'test-key-stub-only';
delete process.env.GEMINI_API_KEY_2;
process.env.SPOTIFY_CLIENT_ID = 'fake-spotify-id';
process.env.SPOTIFY_CLIENT_SECRET = 'fake-spotify-secret';
process.env.CLOUDFLARE_API_TOKEN = 'fake-cf-token';
process.env.CLOUDFLARE_ACCOUNT_ID = 'fake-acct';
process.env.SUPABASE_URL = 'https://fake.supabase.co';
process.env.SUPABASE_ANON_KEY = 'fake-anon-key';
process.env.GMAIL_ACCESS_TOKEN = 'fake-gmail-token';
process.env.AUDD_API_TOKEN = 'fake-audd-token';

const skills = require('../skills');
const subtitles = require('../subtitles');
const aiMod = require('../ai');
const secrets = require('../secrets');
const schedule = require('../schedule');
const presentation = require('../presentation');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail || ''}`}`);
}

// --- Stub AI ----------------------------------------------------------------
async function stubAi(messages) {
  const content = (messages && messages[0] && messages[0].content) || '';
  if (/تحلیل کن/.test(content)) return { ok: true, text: 'تحلیل تست: روند مثبت است؛ نکته‌ی کلیدی اول، دوم و سوم.', model: 'stub' };
  return { ok: true, text: 'STUB ANSWER', model: 'stub' };
}

// --- Stub fetch ---------------------------------------------------------------
let instagramFollowers = 1000;
function stubFetch(url, opts = {}) {
  const u = String(url);
  const body = (obj) => (typeof obj === 'string' ? obj : JSON.stringify(obj));
  const method = String((opts && opts.method) || 'GET').toUpperCase();
  let payload = '';
  let status = 200;
  if (u.includes('api.telegram.org')) {
    payload = body({ ok: true, result: { message_id: 123, chat: { id: -100 } } });
  } else if (u.includes('generativelanguage.googleapis.com')) {
    payload = body({ choices: [{ message: { content: 'تشخیص تست: فوتبال، تیم پرسپولیس، شماره ۷.' } }] });
  } else if (u.includes('i.instagram.com')) {
    payload = body({ data: { user: { username: 'testuser', full_name: 'Test User', biography: 'bio تست', edge_followed_by: { count: instagramFollowers }, edge_follow: { count: 10 }, edge_owner_to_timeline_media: { count: 3, edges: [{ node: { shortcode: 'ABC123', edge_liked_by: { count: 42 }, edge_media_to_comment: { count: 5 }, edge_media_to_caption: { edges: [{ node: { text: 'پست تست' } }] }, taken_at_timestamp: 1764547200 } }, { node: { shortcode: 'DEF456', edge_liked_by: { count: 7 }, edge_media_to_comment: { count: 1 }, edge_media_to_caption: { edges: [] }, taken_at_timestamp: 1764547200 } }] } } } });
  } else if (u.includes('tikwm.com/api/user/info')) {
    payload = body({ code: 0, data: { user: { unique_id: 'testuser', nickname: 'Test User', verified: true, avatarLarger: '' }, stats: { follower_count: 5000, following_count: 100, video_count: 20, heart_count: 999 } } });
  } else if (u.includes('tikwm.com/api/user/posts')) {
    payload = body({ code: 0, data: { videos: [{ video_id: '111', title: 'ویدیوی تست', play_count: 1000, digg_count: 50, comment_count: 3, share_count: 2 }, { video_id: '222', title: 'ویدیوی دوم', play_count: 500, digg_count: 20, comment_count: 1, share_count: 0 }] } });
  } else if (u.includes('cdn.syndication.twimg.com')) {
    payload = body({ body: [{ id_str: '1', text: 'سلام تست از X', created_at: 'Mon Dec 01 00:00:00 +0000 2026', favorite_count: 10, retweet_count: 2, user: { screen_name: 'testuser', name: 'Test User', profile_image_url_https: 'https://x.com/img.jpg' } }, { id_str: '2', text: 'توییت دوم', created_at: 'Mon Dec 01 01:00:00 +0000 2026', favorite_count: 3, retweet_count: 0, user: { screen_name: 'testuser', name: 'Test User' } }] });
  } else if (u.includes('pinterest.com/testuser')) {
    payload = '<html><head><meta property="og:title" content="Test User (testuser) | Pinterest"><meta property="og:description" content="توضیح تست پینترست"></head><body>{"follower_count": 42, "following_count": 9, "pin_count": 7}</body></html>';
  } else if (u.includes('soundcloud.com/oembed')) {
    payload = body({ title: 'Test Track', author_name: 'Test Artist', author_url: 'https://soundcloud.com/test', thumbnail_url: 'https://i1.sndcdn.com/x.jpg' });
  } else if (u.includes('accounts.spotify.com/api/token')) {
    payload = body({ access_token: 'fake-spotify-token', token_type: 'Bearer', expires_in: 3600 });
  } else if (u.includes('api.spotify.com/v1/search')) {
    payload = body({ tracks: { items: [{ name: 'Test Track', artists: [{ name: 'Test Artist' }], album: { name: 'Test Album' }, external_urls: { spotify: 'https://open.spotify.com/track/1' }, preview_url: 'https://p.scdn.co/preview' }] }, artists: { items: [] }, albums: { items: [] } });
  } else if (u.includes('api.cloudflare.com')) {
    if (u.includes('/zones')) payload = body({ success: true, result: [{ id: 'zone1', name: 'example.com', status: 'active', plan: { name: 'Free' } }] });
    else if (/\/workers\/scripts\/[^/]+\/settings$/.test(u)) payload = body({ success: true, result: { usage_model: 'standard' } });
    else if (/\/workers\/scripts\/[^/]+$/.test(u)) payload = body({ success: true, result: { id: 'worker-a', created_on: '2026-01-01', modified_on: '2026-01-02' } });
    else payload = body({ success: true, result: [{ id: 'worker-a', created_on: '2026-01-01', modified_on: '2026-01-02' }, { id: 'worker-b', created_on: '2026-01-01', modified_on: '2026-01-03' }] });
  } else if (u.includes('fake.supabase.co/rest/v1/notes')) {
    payload = method === 'POST'
      ? body([{ id: 3, title: 'یادداشت تازه' }])
      : body([{ id: 1, title: 'یادداشت یک' }, { id: 2, title: 'یادداشت دو' }]);
  } else if (u.includes('gmail.googleapis.com')) {
    if (u.includes('/messages/send')) payload = body({ id: 'msg-999', threadId: 't1' });
    else if (/\/messages\/m1/.test(u)) payload = body({ id: 'm1', threadId: 't1', snippet: 'سلام تست', labelIds: ['INBOX'], payload: { headers: [{ name: 'From', value: 'a@b.com' }, { name: 'To', value: 'me@x.com' }, { name: 'Subject', value: 'سلام تست' }, { name: 'Date', value: 'Mon, 1 Dec 2026' }], mimeType: 'text/plain', body: { data: Buffer.from('متن تست ایمیل', 'utf8').toString('base64') } } });
    else payload = body({ messages: [{ id: 'm1', threadId: 't1' }, { id: 'm2', threadId: 't1' }], resultSizeEstimate: 2 });
  } else if (u.includes('api.audd.io')) {
    payload = body({ status: 'success', result: { title: 'Test Song', artist: 'Test Artist', album: 'Test Album', release_date: '2020-01-01', song_link: 'https://audd.io/x', score: 95 } });
  } else if (u.includes('musicbrainz.org')) {
    payload = body({ recordings: [{ id: 'mb1', title: 'Test Song', 'artist-credit': [{ artist: { name: 'Test Artist' } }], length: 200000 }] });
  } else if (u.includes('itunes.apple.com')) {
    payload = body({ results: [{ trackName: 'Test Song', artistName: 'Test Artist', collectionName: 'Test Album', previewUrl: 'https://audio.itunes.apple.com/preview', artworkUrl100: '', primaryGenreName: 'Pop', releaseDate: '2020-01-01', trackViewUrl: 'https://music.apple.com/x' }] });
  } else if (u.includes('api.tgju.org')) {
    payload = u.includes('geram18')
      ? body({ data: [['250000000', '249000000', '258000000', '257853000', '1000000', '0.4', '2026-12-01', '1405/09/10']] })
      : body({ data: [['2900000', '2890000', '2960000', '2950000', '10000', '0.34', '2026-12-01', '1405/09/10']] });
  } else if (u.includes('geocoding-api.open-meteo')) {
    payload = body({ results: [{ name: 'تهران', latitude: 35.7, longitude: 51.4, country: 'ایران' }] });
  } else if (u.includes('api.open-meteo')) {
    payload = body({ current: { temperature_2m: 13.1, relative_humidity_2m: 50, weather_code: 61, wind_speed_10m: 10, time: '2026-12-01T12:00' } });
  } else if (u.includes('fotmob.com')) {
    payload = body({ leagues: [{ name: 'لیگ برتر', ccode: 'IR', matches: [{ home: { name: 'پرسپولیس', score: '1' }, away: { name: 'استقلال', score: '0' }, status: { reason: 'نیمه‌ی دوم' }, time: '45' }] }] });
  } else if (u.includes('t.me/s/')) {
    payload = '<html><head><title>کانال تست — Telegram</title><meta property="og:description" content="توضیح تست کانال"></head><body><div class="tgme_widget_message_wrap"></div><div class="tgme_widget_message_wrap"></div></body></html>';
  } else if (u.includes('duckduckgo')) {
    payload = '<html><body><a class="result__a" href="https://example.com/n1">تیتر تست</a><a class="result__snippet" href="#">متن تست</a></body></html>';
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

// Instagram 403 variant: proves the honest login-required refusal.
function fetch403(url) {
  return Promise.resolve({
    ok: false, status: 403,
    text: async () => '{"message": "login required"}',
    json: async () => ({ message: 'login required' }),
  });
}

const sharedScheduler = new schedule.Scheduler(() => {});
const CTX = { fetchImpl: stubFetch, ai: stubAi, userId: 999006, chatId: -100, outDir: path.join(TMP, `mini-hermes-v6-out-${stamp}`), scheduler: sharedScheduler };
fs.mkdirSync(CTX.outDir, { recursive: true });

const EXPECTED_SCREENS = ['home', 'help', 'chat', 'live', 'browser', 'accounts', 'files', 'knowledge', 'gamedev', 'stream', 'system', 'factory', 'services', 'tools', 'skills', 'memory', 'status', 'disk', 'limits', 'quota', 'model', 'addgroup', 'support', 'documents', 'audio', 'research', 'medical', 'cinema', 'sports', 'radio', 'music', 'games', 'dev', 'commands'];

(async () => {
  // --- 1. Totals: total / wired / 0 (dynamic — the count grows as
  // skills are added; the invariant is total == wired, missing 0) ---
  const list = skills.listSkills();
  check(`totals: ${list.total} skills, ${list.wired} wired / 0 missing`, list.total === list.wired && list.missing === 0,
    `total=${list.total} wired=${list.wired} missing=${list.missing}`);
  check('coverage: map in sync with skills/ files on disk',
    skills.verifyCoverageAgainstDisk().inSync, JSON.stringify(skills.verifyCoverageAgainstDisk()));
  const covMd = fs.readFileSync(path.join(__dirname, '..', 'SKILLS_COVERAGE.md'), 'utf8');
  const rows = (covMd.match(/^\| `[a-z0-9-]+` \| (WIRED|MISSING) \|/gm) || []).length;
  check(`coverage: SKILLS_COVERAGE.md has ${list.total} WIRED rows, 0 MISSING`,
    rows === list.total && (covMd.match(/\| WIRED \|/g) || []).length === list.total && !/\| MISSING \|/.test(covMd) && new RegExp(`- WIRED: \\*\\*${list.total}\\*\\*`).test(covMd),
    `rows=${rows} wired-rows=${(covMd.match(/\| WIRED \|/g) || []).length}`);
  check('coverage: no skill is MISSING in listSkills()',
    list.skills.every((s) => s.status === 'wired' && s.module && s.fn), 'a skill lacks module/fn');

  // --- 2. bot-presentation ---------------------------------------------------
  const menu = await skills.runSkill('bot-presentation', { screen: 'home' }, CTX);
  check(`bot-presentation: home screen returns live menu with ${list.total}/${list.total} coverage + buttons`,
    menu.ok === true && new RegExp(`${list.total} از ${list.total}`).test(menu.text || '') && Array.isArray(menu.replyMarkup.inline_keyboard) && menu.replyMarkup.inline_keyboard.length >= 8,
    JSON.stringify(menu).slice(0, 200));
  const menuList = await skills.runSkill('bot-presentation', { action: 'list' }, CTX);
  check('bot-presentation: screen list matches server.js panelScreen keys exactly',
    menuList.ok === true && JSON.stringify(menuList.screens) === JSON.stringify(EXPECTED_SCREENS),
    `screens=${(menuList.screens || []).join(',')}`);
  check('presentation: SCREENS constant equals server.js panelScreen key list',
    JSON.stringify(presentation.SCREENS) === JSON.stringify(EXPECTED_SCREENS), '');
  const menuStatus = await skills.runSkill('bot-presentation', { screen: 'status' }, CTX);
  check('bot-presentation: status screen carries real os status (uptime/mem)',
    menuStatus.ok === true && menuStatus.status && typeof menuStatus.status.uptimeSec === 'number' && menuStatus.status.memTotalMB > 0,
    JSON.stringify(menuStatus.status || {}).slice(0, 150));
  const menuModel = await skills.runSkill('bot-presentation', { screen: 'model' }, CTX);
  check('bot-presentation: model screen lists the real Gemini lanes',
    menuModel.ok === true && menuModel.model && menuModel.model.models.includes('gemini-3.8-flash') && !menuModel.model.models.includes('gemini-2.5-flash'),
    JSON.stringify(menuModel.model || {}).slice(0, 150));
  const menuBad = await skills.runSkill('bot-presentation', { screen: 'nope' }, CTX);
  check('bot-presentation: unknown screen is refused, not invented', menuBad.ok === false, JSON.stringify(menuBad).slice(0, 120));
  const pill = presentation.statusPill(Date.now() - 12000, 'در حال جست‌وجو');
  check('bot-presentation: status pill measures real elapsed time (12s)',
    pill.ok === true && pill.elapsedSec >= 12 && /Working — 1\d?s/.test(pill.text), pill.text);

  // --- 3. cloudflare ---------------------------------------------------------
  const cfWorkers = await skills.runSkill('cloudflare', { action: 'workers' }, CTX);
  check('cloudflare: list workers returns the real API records (worker-a, worker-b)',
    cfWorkers.ok === true && cfWorkers.count === 2 && cfWorkers.workers.map((w) => w.id).join(',') === 'worker-a,worker-b',
    JSON.stringify(cfWorkers).slice(0, 200));
  const cfOne = await skills.runSkill('cloudflare', { action: 'worker', name: 'worker-a' }, CTX);
  check('cloudflare: single worker lookup returns its record',
    cfOne.ok === true && cfOne.worker && cfOne.worker.id === 'worker-a', JSON.stringify(cfOne).slice(0, 150));
  const cfZones = await skills.runSkill('cloudflare', { action: 'zones' }, CTX);
  check('cloudflare: zones list returns example.com (active)',
    cfZones.ok === true && cfZones.zones[0].name === 'example.com' && cfZones.zones[0].status === 'active',
    JSON.stringify(cfZones).slice(0, 150));
  delete process.env.CLOUDFLARE_API_TOKEN;
  const cfNoToken = await skills.runSkill('cloudflare', { action: 'workers' }, CTX);
  process.env.CLOUDFLARE_API_TOKEN = 'fake-cf-token';
  check('cloudflare: without a token it names CLOUDFLARE_API_TOKEN (no fake data)',
    cfNoToken.ok === false && /CLOUDFLARE_API_TOKEN/.test(cfNoToken.error || ''), JSON.stringify(cfNoToken).slice(0, 150));
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  const cfNoAcct = await skills.runSkill('cloudflare', { action: 'workers' }, CTX);
  process.env.CLOUDFLARE_ACCOUNT_ID = 'fake-acct';
  check('cloudflare: without an account id it names CLOUDFLARE_ACCOUNT_ID',
    cfNoAcct.ok === false && /CLOUDFLARE_ACCOUNT_ID/.test(cfNoAcct.error || ''), JSON.stringify(cfNoAcct).slice(0, 150));

  // --- 4. credential-setup ---------------------------------------------------
  const credSetup = await skills.runSkill('credential-setup', { action: 'setup', label: 'test-api-key', kind: 'api_key' }, CTX);
  check('credential-setup: setup registers a pending intake (label + kind, no value)',
    credSetup.ok === true && credSetup.intake.status === 'pending' && credSetup.intake.label === 'test-api-key',
    JSON.stringify(credSetup).slice(0, 150));
  const credStore = await skills.runSkill('credential-setup', { action: 'store', label: 'test-api-key', value: 'sekrit-value-123', ttlSec: 300 }, CTX);
  check('credential-setup: store accepts the value but returns NO value in its result',
    credStore.ok === true && !JSON.stringify(credStore).includes('sekrit-value-123'),
    JSON.stringify(credStore).slice(0, 150));
  const credList = await skills.runSkill('credential-setup', { action: 'list' }, CTX);
  check('credential-setup: list shows the label WITHOUT the value',
    credList.ok === true && credList.intakes.some((i) => i.label === 'test-api-key' && i.status === 'received') && !JSON.stringify(credList).includes('sekrit-value-123'),
    JSON.stringify(credList).slice(0, 150));
  const credOnce = secrets.get('test-api-key');
  const credTwice = secrets.get('test-api-key');
  check('credential-setup: the stored value reads exactly once, then is gone',
    credOnce.ok === true && credOnce.value === 'sekrit-value-123' && credTwice.ok === false,
    `${JSON.stringify(credOnce).slice(0, 60)} / ${JSON.stringify(credTwice).slice(0, 60)}`);
  const credStore2 = await skills.runSkill('credential-setup', { action: 'store', label: 'test-api-key', value: 'x' }, CTX);
  check('credential-setup: second store to a received label is refused',
    credStore2.ok === false, JSON.stringify(credStore2).slice(0, 120));
  const credNoSetup = await skills.runSkill('credential-setup', { action: 'store', label: 'never-setup', value: 'x' }, CTX);
  check('credential-setup: store without a setup is refused',
    credNoSetup.ok === false && /setup/.test(credNoSetup.error || ''), JSON.stringify(credNoSetup).slice(0, 120));

  // --- 5. draft-first-workflow ----------------------------------------------
  const d1 = await skills.runSkill('draft-first-workflow', { action: 'create', summary: 'ساخت صفحه‌ی تست', plan: 'قدم ۱: فایل بساز. قدم ۲: تست کن.', files: ['test.html'], test: 'باز کردن صفحه', risks: 'هیچ' }, CTX);
  check('draft-first-workflow: create returns a draft (status draft)',
    d1.ok === true && d1.draft && d1.draft.status === 'draft' && d1.draft.id, JSON.stringify(d1).slice(0, 200));
  const draftId = d1.draft.id;
  const dGet = await skills.runSkill('draft-first-workflow', { action: 'get', id: draftId }, CTX);
  check('draft-first-workflow: get returns the same draft',
    dGet.ok === true && dGet.draft.plan.includes('قدم ۱'), JSON.stringify(dGet).slice(0, 150));
  const dEdit = await skills.runSkill('draft-first-workflow', { action: 'edit', id: draftId, plan: 'قدم ۱: فایل بساز. قدم ۲: تست کن. قدم ۳: تحویل بده.' }, CTX);
  check('draft-first-workflow: edit updates the plan before approval',
    dEdit.ok === true && dEdit.draft.plan.includes('قدم ۳'), JSON.stringify(dEdit).slice(0, 150));
  const dApprove = await skills.runSkill('draft-first-workflow', { action: 'approve', id: draftId }, CTX);
  check('draft-first-workflow: approve marks approved (no sendFn, says so plainly)',
    dApprove.ok === true && dApprove.draft.status === 'approved' && dApprove.sent === null, JSON.stringify(dApprove).slice(0, 150));
  const dApprove2 = await skills.runSkill('draft-first-workflow', { action: 'approve', id: draftId }, CTX);
  check('draft-first-workflow: double-approve is refused', dApprove2.ok === false, JSON.stringify(dApprove2).slice(0, 120));
  const d2 = await skills.runSkill('draft-first-workflow', { action: 'create', summary: 'ارسال تست به گروه', plan: 'متن تست', kind: 'telegram', target: '-100' }, CTX);
  const d2Approve = await skills.runSkill('draft-first-workflow', { action: 'approve', id: d2.draft.id }, CTX);
  check('draft-first-workflow: approve of a telegram draft REALLY sends it (stub message_id 123)',
    d2Approve.ok === true && d2Approve.sent && d2Approve.sent.messageId === 123, JSON.stringify(d2Approve).slice(0, 200));
  const d3 = await skills.runSkill('draft-first-workflow', { action: 'create', summary: 'پیش‌نویس ردشدنی', plan: 'x' }, CTX);
  const d3Reject = await skills.runSkill('draft-first-workflow', { action: 'reject', id: d3.draft.id, reason: 'نمی‌خواهم' }, CTX);
  check('draft-first-workflow: reject marks rejected and builds nothing',
    d3Reject.ok === true && d3Reject.draft.status === 'rejected', JSON.stringify(d3Reject).slice(0, 120));
  const dEmpty = await skills.runSkill('draft-first-workflow', { action: 'create' }, CTX);
  check('draft-first-workflow: empty draft is refused', dEmpty.ok === false, JSON.stringify(dEmpty).slice(0, 120));

  // --- 6. email ---------------------------------------------------------------
  const emList = await skills.runSkill('email', { action: 'list' }, CTX);
  check('email: Gmail list returns 2 real-shaped messages',
    emList.ok === true && emList.count === 2 && emList.messages[0].id === 'm1', JSON.stringify(emList).slice(0, 150));
  const emGet = await skills.runSkill('email', { action: 'get', id: 'm1' }, CTX);
  check('email: Gmail get returns subject + decoded Persian body',
    emGet.ok === true && emGet.subject === 'سلام تست' && /متن تست ایمیل/.test(emGet.body || ''), JSON.stringify(emGet).slice(0, 200));
  const emSend = await skills.runSkill('email', { action: 'send', to: 'friend@example.com', subject: 'تست', text: 'سلام، این یک تست است.' }, CTX);
  check('email: Gmail send returns a real message id (msg-999)',
    emSend.ok === true && emSend.id === 'msg-999' && emSend.to === 'friend@example.com', JSON.stringify(emSend).slice(0, 150));
  const emBadTo = await skills.runSkill('email', { action: 'send', to: 'not-an-email', subject: 'x', text: 'y' }, CTX);
  check('email: bad recipient address is refused', emBadTo.ok === false, JSON.stringify(emBadTo).slice(0, 120));
  delete process.env.GMAIL_ACCESS_TOKEN;
  const emNoToken = await skills.runSkill('email', { action: 'list' }, CTX);
  process.env.GMAIL_ACCESS_TOKEN = 'fake-gmail-token';
  check('email: without a token it names GMAIL_ACCESS_TOKEN',
    emNoToken.ok === false && /GMAIL_ACCESS_TOKEN/.test(emNoToken.error || ''), JSON.stringify(emNoToken).slice(0, 150));

  // --- 7. instagram + engagement + monitoring ---------------------------------
  const ig = await skills.runSkill('instagram', { username: 'testuser' }, CTX);
  check('instagram: profile returns real counts (1000 followers, 3 posts)',
    ig.ok === true && ig.username === 'testuser' && ig.followers === 1000 && ig.posts === 3, JSON.stringify(ig).slice(0, 200));
  const ig403 = await skills.runSkill('instagram', { username: 'testuser' }, { ...CTX, fetchImpl: fetch403 });
  check('instagram: a 403 honestly says a logged-in session is needed (no fake profile)',
    ig403.ok === false && /نشست واردشده/.test(ig403.error || ''), JSON.stringify(ig403).slice(0, 200));
  const igEng = await skills.runSkill('instagram-engagement-reading', { username: 'testuser' }, CTX);
  check('instagram-engagement: recent posts carry real like/comment counts (42/5, 7/1)',
    igEng.ok === true && igEng.posts.length === 2 && igEng.posts[0].likes === 42 && igEng.posts[0].comments === 5 && igEng.posts[1].likes === 7,
    JSON.stringify(igEng.posts || []));
  const igMon1 = await skills.runSkill('instagram-page-monitoring', { username: 'testuser' }, CTX);
  check('instagram-monitoring: first check stores the baseline (1000 followers)',
    igMon1.ok === true && igMon1.kind === 'baseline' && igMon1.baseline.followers === 1000, JSON.stringify(igMon1).slice(0, 200));
  instagramFollowers = 1005;
  const igMon2 = await skills.runSkill('instagram-page-monitoring', { username: 'testuser' }, CTX);
  check('instagram-monitoring: second check diffs the real change (+5 followers)',
    igMon2.ok === true && igMon2.changed === true && igMon2.changes.some((c) => c.field === 'followers' && c.delta === 5),
    JSON.stringify(igMon2).slice(0, 250));
  instagramFollowers = 1000;

  // --- 8. news-analysis --------------------------------------------------------
  const na = await skills.runSkill('news-analysis', { topic: 'ایران' }, CTX);
  check('news-analysis: live news + real AI analysis (stub) with articles attached',
    na.ok === true && /تحلیل تست/.test(na.analysis || '') && na.articles.length === 1 && na.articles[0].title === 'تیتر تست',
    JSON.stringify(na).slice(0, 250));

  // --- 9. pinterest ------------------------------------------------------------
  const pin = await skills.runSkill('pinterest', { username: 'testuser' }, CTX);
  check('pinterest: public profile returns title + real counts (42 followers, 7 pins)',
    pin.ok === true && /Test User/.test(pin.title || '') && pin.followers === 42 && pin.pins === 7, JSON.stringify(pin).slice(0, 200));

  // --- 10. scheduled-reports ---------------------------------------------------
  const repMorning = await skills.runSkill('scheduled-reports', { action: 'build', kind: 'morning', city: 'تهران' }, CTX);
  check('scheduled-reports: morning report is built from LIVE data (weather 13.1 + dollar 295000 + news)',
    repMorning.ok === true && repMorning.sections.weather.temperature === 13.1 && repMorning.sections.dollar.priceToman === 295000 && /تیتر تست/.test(repMorning.text || ''),
    (repMorning.text || JSON.stringify(repMorning)).slice(0, 250));
  const repFinance = await skills.runSkill('scheduled-reports', { action: 'build', kind: 'finance' }, CTX);
  check('scheduled-reports: finance report has dollar + 18k gold (25785300)',
    repFinance.ok === true && repFinance.sections.dollar.priceToman === 295000 && repFinance.sections.gold.gram18Toman === 25785300,
    (repFinance.text || '').slice(0, 200));
  const repSched = await skills.runSkill('scheduled-reports', { action: 'schedule', kind: 'morning', minutes: 60, city: 'تهران' }, CTX);
  check('scheduled-reports: schedule registers a job AND builds a live preview now',
    repSched.ok === true && repSched.id && /13\.1/.test(repSched.preview || ''), JSON.stringify(repSched).slice(0, 250));
  const repList = await skills.runSkill('scheduled-reports', { action: 'list' }, CTX);
  check('scheduled-reports: list shows the scheduled job',
    repList.ok === true && repList.reports.length === 1 && repList.reports[0].kind === 'morning', JSON.stringify(repList).slice(0, 150));
  const repCancel = await skills.runSkill('scheduled-reports', { action: 'cancel', id: repSched.id }, CTX);
  check('scheduled-reports: cancel removes the job', repCancel.ok === true, JSON.stringify(repCancel).slice(0, 120));
  const repBadKind = await skills.runSkill('scheduled-reports', { action: 'build', kind: 'nope' }, CTX);
  check('scheduled-reports: unknown kind is refused', repBadKind.ok === false, JSON.stringify(repBadKind).slice(0, 120));

  // --- 11. song-identification-music -------------------------------------------
  const songText = await skills.runSkill('song-identification-music', { lyrics: 'Test Song' }, CTX);
  check('song-identification: lyrics search returns MusicBrainz + iTunes matches (Test Song)',
    songText.ok === true && songText.recordings.length === 1 && songText.recordings[0].title === 'Test Song' && songText.previews.length === 1 && songText.previews[0].track === 'Test Song',
    JSON.stringify(songText).slice(0, 300));
  const clipPath = path.join(CTX.outDir, 'test-clip.mp3');
  fs.writeFileSync(clipPath, Buffer.from('ID3' + 'x'.repeat(100)));
  const songFile = await skills.runSkill('song-identification-music', { file: clipPath }, CTX);
  check('song-identification: audio file is recognised by AudD (Test Song / Test Artist)',
    songFile.ok === true && songFile.title === 'Test Song' && songFile.artist === 'Test Artist' && songFile.source === 'AudD',
    JSON.stringify(songFile).slice(0, 200));
  delete process.env.AUDD_API_TOKEN;
  const songNoKey = await skills.runSkill('song-identification-music', { file: clipPath }, CTX);
  process.env.AUDD_API_TOKEN = 'fake-audd-token';
  check('song-identification: file without AUDD_API_TOKEN names the token (no fake song)',
    songNoKey.ok === false && /AUDD_API_TOKEN/.test(songNoKey.error || ''), JSON.stringify(songNoKey).slice(0, 200));
  const songSave = await skills.runSkill('song-identification-music', { action: 'save', title: 'Test Song', artist: 'Test Artist' }, CTX);
  const songList = await skills.runSkill('song-identification-music', { action: 'list' }, CTX);
  check('song-identification: save + list round-trips the identified song',
    songSave.ok === true && songList.ok === true && songList.songs.some((s) => s.title === 'Test Song'), JSON.stringify(songList).slice(0, 150));

  // --- 12. soundcloud ----------------------------------------------------------
  const sc = await skills.runSkill('soundcloud', { url: 'https://soundcloud.com/test/test-track' }, CTX);
  check('soundcloud: oEmbed resolves a real track (Test Track / Test Artist)',
    sc.ok === true && sc.title === 'Test Track' && sc.author === 'Test Artist', JSON.stringify(sc).slice(0, 200));
  delete process.env.SOUNDCLOUD_CLIENT_ID;
  const scSearch = await skills.runSkill('soundcloud', { query: 'Test Song' }, CTX);
  check('soundcloud: search without a client_id falls back to web search and SAYS SO',
    scSearch.ok === true && /SOUNDCLOUD_CLIENT_ID/.test(scSearch.note || '') && scSearch.results.length > 0,
    JSON.stringify(scSearch).slice(0, 250));

  // --- 13. sports-recognition ---------------------------------------------------
  const pngPath = path.join(CTX.outDir, 'sport-photo.png');
  execFileSync('python3', ['-c', `from PIL import Image; Image.new('RGB', (100, 100), (30, 120, 30)).save(${JSON.stringify(pngPath)})`]);
  const sr = await skills.runSkill('sports-recognition', { file: pngPath }, CTX);
  check('sports-recognition: vision lane identifies from a real image file (stub Gemini)',
    sr.ok === true && /پرسپولیس/.test(sr.recognition || '') && sr.model === 'gemini-3.8-flash', JSON.stringify(sr).slice(0, 200));
  const visionDirect = await aiMod.aiVisionImage(Buffer.from('x').toString('base64'), 'تست', { fetchImpl: stubFetch });
  check('ai.js: aiVisionImage runs the real Gemini chat-completions path (stub)',
    visionDirect.ok === true && /پرسپولیس/.test(visionDirect.text || ''), JSON.stringify(visionDirect).slice(0, 150));
  delete process.env.GEMINI_API_KEY;
  const srNoKey = await skills.runSkill('sports-recognition', { file: pngPath }, CTX);
  process.env.GEMINI_API_KEY = 'test-key-stub-only';
  check('sports-recognition: without a key it names GEMINI_API_KEY (no fake team)',
    srNoKey.ok === false && /GEMINI_API_KEY/.test(srNoKey.error || ''), JSON.stringify(srNoKey).slice(0, 150));
  const srConfirm = await skills.runSkill('sports-recognition', { action: 'confirm', team: 'پرسپولیس', note: 'لباس قرمز، تاییدشده' }, CTX);
  check('sports-recognition: a confirmed recognition is saved to memory',
    srConfirm.ok === true, JSON.stringify(srConfirm).slice(0, 120));

  // --- 14. sports-reminders-alerts ----------------------------------------------
  const follow = await skills.runSkill('sports-setup', { action: 'follow', team: 'پرسپولیس', league: 'لیگ برتر' }, CTX);
  check('sports-reminders: precondition — پرسپولیس is followed', follow.ok === true, JSON.stringify(follow).slice(0, 120));
  const al1 = await skills.runSkill('sports-reminders-alerts', { action: 'check' }, CTX);
  check('sports-reminders: first live check reports the پرسپولیس match (FotMob) as a new alert',
    al1.ok === true && al1.alerts.length === 1 && al1.alerts[0].type === 'match-found' && /پرسپولیس/.test(al1.alerts[0].text || ''),
    JSON.stringify(al1).slice(0, 300));
  const al2 = await skills.runSkill('sports-reminders-alerts', { action: 'check' }, CTX);
  check('sports-reminders: identical second check fires NO alert (no change, no spam)',
    al2.ok === true && al2.alertCount === 0, JSON.stringify(al2).slice(0, 200));
  const alSched = await skills.runSkill('sports-reminders-alerts', { action: 'schedule', intervalMinutes: 30 }, CTX);
  check('sports-reminders: schedule stores an alert job',
    alSched.ok === true && alSched.job && alSched.job.intervalMinutes === 30, JSON.stringify(alSched).slice(0, 200));
  const alList = await skills.runSkill('sports-reminders-alerts', { action: 'list' }, CTX);
  check('sports-reminders: list shows the alert job',
    alList.ok === true && alList.jobs.length === 1, JSON.stringify(alList).slice(0, 150));

  // --- 15. spotify ---------------------------------------------------------------
  const sp = await skills.runSkill('spotify', { query: 'Test Song' }, CTX);
  check('spotify: client-credentials search returns a real track (Test Track / Test Artist)',
    sp.ok === true && sp.tracks.length === 1 && sp.tracks[0].name === 'Test Track' && sp.tracks[0].artists[0] === 'Test Artist',
    JSON.stringify(sp).slice(0, 250));
  delete process.env.SPOTIFY_CLIENT_ID;
  delete process.env.SPOTIFY_CLIENT_SECRET;
  const spNoKey = await skills.runSkill('spotify', { query: 'Test Song' }, CTX);
  process.env.SPOTIFY_CLIENT_ID = 'fake-spotify-id';
  process.env.SPOTIFY_CLIENT_SECRET = 'fake-spotify-secret';
  check('spotify: without credentials it names SPOTIFY_CLIENT_ID + SPOTIFY_CLIENT_SECRET',
    spNoKey.ok === false && /SPOTIFY_CLIENT_ID/.test(spNoKey.error || '') && /SPOTIFY_CLIENT_SECRET/.test(spNoKey.error || ''),
    JSON.stringify(spNoKey).slice(0, 200));

  // --- 16. subtitle-creation -------------------------------------------------------
  const subTr = await skills.runSkill('subtitle-creation', { text: 'سلام دنیا. این یک تست است.' }, CTX);
  const subParsed = subTr.ok ? subtitles.parseSrt(subTr.out) : null;
  check('subtitle-creation: transcript builds a valid SRT (cues timed from 00:00:00,000)',
    subTr.ok === true && subParsed && subParsed.ok && subParsed.cues.length >= 1 && subTr.out.startsWith('1\n00:00:00,000 --> 00:00:02,800'),
    (subTr.out || '').slice(0, 120));
  const subSeg = await skills.runSkill('subtitle-creation', { segments: [{ startMs: 0, endMs: 2000, text: 'سلام' }, { startMs: 2000, endMs: 4000, text: 'دنیا' }] }, CTX);
  check('subtitle-creation: timed segments build an exact 2-cue SRT',
    subSeg.ok === true && subSeg.cues === 2 && subSeg.out.includes('00:00:02,000 --> 00:00:04,000'), (subSeg.out || '').slice(0, 120));
  const subBadSeg = await skills.runSkill('subtitle-creation', { segments: [{ startMs: 5000, endMs: 2000, text: 'بد' }] }, CTX);
  check('subtitle-creation: an end-before-start segment is refused', subBadSeg.ok === false, JSON.stringify(subBadSeg).slice(0, 120));
  const subAudioOnly = await skills.runSkill('subtitle-creation', { file: clipPath }, CTX);
  check('subtitle-creation: audio-only honestly says Whisper is not installed',
    // formats.js names the tool `faster-whisper` (lowercase package
    // name) — case-insensitive match keeps the intent: the skill
    // honestly reports the transcriber is missing.
    subAudioOnly.ok === false && /whisper/i.test(subAudioOnly.error || ''), JSON.stringify(subAudioOnly).slice(0, 150));

  // --- 17. supabase -----------------------------------------------------------------
  const sbQ = await skills.runSkill('supabase', { action: 'query', table: 'notes', limit: 10 }, CTX);
  check('supabase: query returns the real rows (یادداشت یک، یادداشت دو)',
    sbQ.ok === true && sbQ.count === 2 && sbQ.rows[0].title === 'یادداشت یک', JSON.stringify(sbQ).slice(0, 200));
  const sbI = await skills.runSkill('supabase', { action: 'insert', table: 'notes', row: { title: 'یادداشت تازه' } }, CTX);
  check('supabase: insert returns the inserted row (id 3)',
    sbI.ok === true && sbI.rows[0].id === 3, JSON.stringify(sbI).slice(0, 150));
  const sbBadTable = await skills.runSkill('supabase', { action: 'query', table: 'notes; DROP TABLE x' }, CTX);
  check('supabase: an unsafe table name is refused', sbBadTable.ok === false, JSON.stringify(sbBadTable).slice(0, 120));
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_ANON_KEY;
  const sbNoCfg = await skills.runSkill('supabase', { action: 'query', table: 'notes' }, CTX);
  process.env.SUPABASE_URL = 'https://fake.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'fake-anon-key';
  check('supabase: without config it names SUPABASE_URL + SUPABASE_ANON_KEY',
    sbNoCfg.ok === false && /SUPABASE_URL/.test(sbNoCfg.error || '') && /SUPABASE_ANON_KEY/.test(sbNoCfg.error || ''),
    JSON.stringify(sbNoCfg).slice(0, 200));

  // --- 18. telegram-search-awareness --------------------------------------------------
  await skills.runSkill('file-memory', { action: 'set', key: 'شهر', value: 'کرج' }, CTX);
  await skills.runSkill('watchlist', { action: 'add', title: 'اینسپشن' }, CTX);
  const tgQ1 = await skills.runSkill('telegram-search-awareness', { query: 'کرج' }, CTX);
  check('telegram-search: "کرج" is found in the bot’s own memory',
    tgQ1.ok === true && tgQ1.localHits.some((h) => h.source === 'حافظه‌ی شخصی' && /کرج/.test(h.text)), JSON.stringify(tgQ1.localHits || []));
  const tgQ2 = await skills.runSkill('telegram-search-awareness', { query: 'اینسپشن' }, CTX);
  check('telegram-search: "اینسپشن" is found in the watchlist',
    tgQ2.ok === true && tgQ2.localHits.some((h) => h.source === 'فهرست تماشا'), JSON.stringify(tgQ2.localHits || []));
  const tgQ3 = await skills.runSkill('telegram-search-awareness', { query: 'zzzz-no-match-zzz' }, CTX);
  check('telegram-search: no match is a plain empty result, never an invented message',
    tgQ3.ok === true && tgQ3.localCount === 0, JSON.stringify(tgQ3).slice(0, 150));
  const tgWatch = await skills.runSkill('telegram-search-awareness', { action: 'watch', channel: 'testchan' }, CTX);
  check('telegram-search: watch reads a real public channel page (2 posts on page)',
    tgWatch.ok === true && tgWatch.postsOnPage === 2, JSON.stringify(tgWatch).slice(0, 150));

  // --- 19. tiktok -----------------------------------------------------------------------
  const tt = await skills.runSkill('tiktok', { username: 'testuser' }, CTX);
  check('tiktok: profile returns real TikWM data (5000 followers, 20 videos)',
    tt.ok === true && tt.username === 'testuser' && tt.followers === 5000 && tt.videos === 20, JSON.stringify(tt).slice(0, 200));
  const ttV = await skills.runSkill('tiktok', { action: 'videos', username: 'testuser' }, CTX);
  check('tiktok: videos list returns real play/like counts (1000/50, 500/20)',
    ttV.ok === true && ttV.videos.length === 2 && ttV.videos[0].plays === 1000 && ttV.videos[0].likes === 50,
    JSON.stringify(ttV.videos || []));

  // --- 20. x-twitter ----------------------------------------------------------------------
  const xt = await skills.runSkill('x-twitter', { username: 'testuser' }, CTX);
  check('x-twitter: profile returns real syndication tweets (2, first with 10 likes)',
    xt.ok === true && xt.username === 'testuser' && xt.tweets.length === 2 && xt.tweets[0].likes === 10 && /سلام تست/.test(xt.tweets[0].text || ''),
    JSON.stringify(xt).slice(0, 300));

  // --- cleanup + verdict ------------------------------------------------------------------
  try { fs.rmSync(CTX.outDir, { recursive: true, force: true }); } catch { /* ignore */ }
  for (const f of [process.env.WATCHLIST_FILE, process.env.SCHEDULES_FILE, process.env.CALENDAR_FILE, process.env.SPORTS_FILE, process.env.MEMORY_FILE_PATH, process.env.SOCIAL_FILE, process.env.DRAFTS_FILE, process.env.CREDENTIALS_FILE, process.env.MUSIC_FILE, process.env.ALERTS_FILE]) {
    try { fs.unlinkSync(f); } catch { /* ignore */ }
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
})().catch((err) => {
  console.error('test crashed:', err);
  process.exit(1);
});
