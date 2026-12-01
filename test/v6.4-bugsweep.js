'use strict';
// v6.4 bug-sweep proof suite — Mini-Hermes 2026-12-02.
// One section per bug from the sweep list (user order 03:01: fix ALL
// remaining bugs). Each check proves the bug is gone; a "fixed" claim
// without a passing check here is not a fix.
// Run: node test/v6.4-bugsweep.js (exit 0 = all pass)
const assert = require('node:assert');
const { execFileSync, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-hermes-bugsweep-'));
let pass = 0; let fail = 0; let skipped = 0; const failures = [];
async function check(name, fn) {
  try { await fn(); pass++; console.log(`  ok - ${name}`); }
  catch (e) { fail++; failures.push(name); console.log(`FAIL - ${name}: ${e.message}`); }
}
function skip(name, why) { skipped++; console.log(`SKIP - ${name}: ${why}`); }

const jk = require(path.join(ROOT, 'jellykit.js'));
const social = require(path.join(ROOT, 'social.js'));

(async () => {
  // === 1. install-vpn-tools.sh: download_checked rejects a bad download ===
  await check('vpn: download_checked rejects a 9-byte "Not Found" body (the 2026-12-02 sing-box failure)', () => {
    const sh = fs.readFileSync(path.join(ROOT, 'scripts/install-vpn-tools.sh'), 'utf8');
    const fn = sh.slice(sh.indexOf('download_checked() {'), sh.indexOf('echo "=== Xray-core'));
    assert.ok(fn.includes('curl -fsSL'), 'uses curl --fail');
    assert.ok(fn.includes('504b') && fn.includes('1f8b'), 'checks zip/gzip magic');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bugsweep-dl-'));
    fs.writeFileSync(path.join(dir, 'notfound.txt'), 'Not Found');
    const script = `${fn}\ndownload_checked "file://${dir}/notfound.txt" out gzip\n`;
    fs.writeFileSync(path.join(dir, 'run.sh'), script);
    let rc = 0;
    try { execSync(`bash ${path.join(dir, 'run.sh')}`, { stdio: 'pipe' }); } catch (e) { rc = e.status; }
    assert.strictEqual(rc, 1, `expected rc 1, got ${rc}`);
  });
  await check('vpn: download_checked accepts a real gzip and a real zip', () => {
    const sh = fs.readFileSync(path.join(ROOT, 'scripts/install-vpn-tools.sh'), 'utf8');
    const fn = sh.slice(sh.indexOf('download_checked() {'), sh.indexOf('echo "=== Xray-core'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bugsweep-dl2-'));
    execSync(`head -c 2000000 /dev/urandom > ${dir}/big.bin && gzip -c ${dir}/big.bin > ${dir}/big.tar.gz && python3 -c "import zipfile; z=zipfile.ZipFile('${dir}/big.zip','w'); z.write('${dir}/big.bin'); z.close()"`);
    const script = `${fn}\ndownload_checked "file://${dir}/big.tar.gz" out2 gzip || exit 10\ndownload_checked "file://${dir}/big.zip" out3 zip || exit 11\n`;
    fs.writeFileSync(path.join(dir, 'run.sh'), script);
    execSync(`bash ${path.join(dir, 'run.sh')}`, { stdio: 'pipe' });
  });
  await check('vpn: download_checked fails loudly on a real 404 URL', () => {
    const sh = fs.readFileSync(path.join(ROOT, 'scripts/install-vpn-tools.sh'), 'utf8');
    const fn = sh.slice(sh.indexOf('download_checked() {'), sh.indexOf('echo "=== Xray-core'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bugsweep-dl3-'));
    const script = `${fn}\ndownload_checked "https://github.com/SagerNet/sing-box/releases/download/v9.9.9/nope.tar.gz" out gzip\n`;
    fs.writeFileSync(path.join(dir, 'run.sh'), script);
    let rc = 0;
    try { execSync(`bash ${path.join(dir, 'run.sh')}`, { stdio: 'pipe' }); } catch (e) { rc = e.status; }
    assert.strictEqual(rc, 1, `expected rc 1, got ${rc}`);
  });

  // === 2. pydub shim: scripts/pyaudioop.py is a working Python 3 port ===
  await check('pydub: shim has no Python 2 leftovers (buffer(), true-division in int paths)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'scripts/pyaudioop.py'), 'utf8');
    // The header documents the port (it names buffer()/.next() in prose),
    // so check code lines only, not comments.
    const code = src.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
    assert.ok(!/\bbuffer\(/.test(code), 'no buffer() calls in code (create_string_buffer is the ctypes helper and is fine)');
    assert.ok(!/\.next\(\)/.test(code), 'no .next() calls in code');
    assert.ok(/return len\(cp\) \/\/ size/.test(code), '_sample_count uses //');
    assert.ok(/create_string_buffer\(len\(cp\) \/\/ 2\)/.test(code), 'tomono buffer size uses //');
    assert.ok(/new_len = \(len\(cp\) \/\/ size\) \* size2/.test(code), 'lin2lin length uses //');
    assert.ok(/int\(val\)/.test(code), '_put_sample coerces to int');
  });
  await check('pydub: shim ops match stdlib audioop on synthetic audio (ground truth)', () => {
    // This VM's Python 3.12 still ships stdlib audioop: compare the shim
    // against it op by op. On Python 3.13 (codespace) stdlib audioop is
    // gone, so the comparison is skipped there and the shim must still
    // produce the same values it produced here (asserted by the checks
    // below, which hard-code the stdlib results for the fixtures).
    const py = `
import sys, struct, importlib.util
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'scripts'))})
import pyaudioop as shim
try:
    import audioop as ref
    have_ref = True
except ImportError:
    have_ref = False
def s16(vals): return struct.pack('<%dh' % len(vals), *vals)
a = s16([1000, -2000, 3000, -4000, 5000, -6000])
b = s16([500, 500, -500, -500, 1000, -1000])
def cmp(name, fn, *args):
    got = fn(*args)
    if have_ref:
        want = getattr(ref, name)(*args)
        assert got == want, f'{name}: shim={got} stdlib={want}'
    return got
assert cmp('add', shim.add, a, b, 2) == s16([1500, -1500, 2500, -4500, 6000, -7000])
assert cmp('mul', shim.mul, a, 2, 2) == s16([2000, -4000, 6000, -8000, 10000, -12000])
assert cmp('bias', shim.bias, a, 2, 100) == s16([1100, -1900, 3100, -3900, 5100, -5900])
assert cmp('reverse', shim.reverse, a, 2) == s16([-6000, 5000, -4000, 3000, -2000, 1000])
assert cmp('max', shim.max, a, 2) == 6000
assert cmp('minmax', shim.minmax, a, 2) == (-6000, 5000)
assert cmp('rms', shim.rms, a, 2) == 3894
assert cmp('avg', shim.avg, a, 2) == -500
assert cmp('getsample', shim.getsample, a, 2, 3) == -4000
assert cmp('cross', shim.cross, a, 2) == 5
# tomono / tostereo (stereo fixture: L/R pairs)
st = s16([1000, 2000, -1000, -2000])
assert cmp('tomono', shim.tomono, st, 2, 0.5, 0.5) == s16([1500, -1500])
assert cmp('tostereo', shim.tostereo, s16([1000, -1000]), 2, 1, 0.5) == s16([1000, 500, -1000, -500])
# lin2lin 2->4 and 4->2
assert cmp('lin2lin', shim.lin2lin, s16([256, -256]), 2, 4) == struct.pack('<2i', 256 << 16, -256 << 16)
assert cmp('lin2lin', shim.lin2lin, struct.pack('<2i', 65536, -65536), 4, 2) == s16([1, -1])
# ratecv 44100 -> 22050 (mono): output frames ~half the input
d, st2 = shim.ratecv(s16([1000]*20), 2, 1, 44100, 22050, None)
assert len(d) // 2 in (9, 10, 11), f'ratecv frames={len(d)//2}'
if have_ref:
    rd, _ = ref.ratecv(s16([1000]*20), 2, 1, 44100, 22050, None)
    assert len(d) == len(rd), f'ratecv len shim={len(d)} stdlib={len(rd)}'
print('SHIM-OPS-OK' + ('' if have_ref else ' (no stdlib audioop here; values hard-checked above)'))
`;
    const out = execFileSync('python3', ['-c', py], { encoding: 'utf8' });
    assert.ok(out.includes('SHIM-OPS-OK'), out);
  });
  await check('pydub: full pydub end-to-end with stdlib audioop blocked (simulates Python 3.13)', () => {
    let hasPydub = false;
    try { execFileSync('python3', ['-c', 'import pydub'], { stdio: 'pipe' }); hasPydub = true; } catch { /* skip below */ }
    if (!hasPydub) { skip('pydub e2e (no pydub on this machine)', 'pydub is installed by install-extra-tools.sh on the codespace; this VM has no system pydub — the shim unit tests above are the portable proof'); return; }
    const py = `
import sys
sys.modules['audioop'] = None  # simulate Python 3.13 (no stdlib audioop)
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'scripts'))})
from pydub import AudioSegment
from pydub.generators import Sine
import os
seg = Sine(440).to_audio_segment(duration=1000)
assert len(seg) == 1000
assert len(seg[:500] + seg[:500]) == 1000
assert len(seg.fade_in(100).fade_out(100)) == 1000
assert len(seg.overlay(Sine(660).to_audio_segment(duration=1000))) == 1000
assert seg.set_channels(1).channels == 1
seg.export(${JSON.stringify(path.join(TMP, 'pydub-e2e.wav'))}, format='wav')
back = AudioSegment.from_wav(${JSON.stringify(path.join(TMP, 'pydub-e2e.wav'))})
assert len(back) == 1000
print('PYDUB-E2E-OK')
`;
    const out = execFileSync('python3', ['-c', py], { encoding: 'utf8' });
    assert.ok(out.includes('PYDUB-E2E-OK'), out);
  });

  // === 3. probeModels: one transient 500 must not demote the primary ===
  await check('probe: transient 500/timeout branch retries once in source (not give-up)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    const m = src.match(/Timeout, network error, 500[\s\S]*?if \(attempt === 1\) modelDone = true;/);
    assert.ok(m, 'transient branch retries once');
    assert.ok(!/Timeout, network error, 500, …: stop trying this model/.test(src), 'old give-up comment gone');
  });
  await check('probe: primary 500 once then 200 stays primary (behavioural, extracted probeModels)', async () => {
    const res = await runProbeScenario([500, 200]);
    assert.strictEqual(res.primary, 'gemini-3-flash-preview', `primary=${res.primary}`);
    assert.strictEqual(res.callsForPrimary, 2, `primary was tried ${res.callsForPrimary}x (retry)`);
  });
  await check('probe: primary 500 twice demotes to the next model (consecutive failures)', async () => {
    const res = await runProbeScenario([500, 500, 200]);
    assert.strictEqual(res.primary, 'gemini-2.0-flash', `primary=${res.primary}`);
    assert.strictEqual(res.callsForPrimary, 2, `primary was tried ${res.callsForPrimary}x`);
  });

  // === 4. JellyKit qr-generator: link role + a[download] fallback + bounded click ===
  await check('jellykit: qr-generator works when Download is a LINK, not a button', async () => {
    const page = makeQrFakePage({ control: 'link' });
    const r = await jk.runJellykitTool('qr-generator', { text: 'https://example.com' }, {}, { browserSession: fakeSession(page) });
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.kind, 'file');
    assert.deepStrictEqual([...fs.readFileSync(r.out).slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    fs.unlinkSync(r.out);
  });
  await check('jellykit: qr-generator works via the a[download] fallback when no role matches', async () => {
    const page = makeQrFakePage({ control: 'anchor' });
    const r = await jk.runJellykitTool('qr-generator', { text: 'https://example.com' }, {}, { browserSession: fakeSession(page) });
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.kind, 'file');
    fs.unlinkSync(r.out);
  });
  await check('jellykit: action-button clicks are bounded (<= 10 s), never the 30 s step timeout', async () => {
    const timeouts = [];
    const page = makeQrFakePage({ control: 'link', clickTimeouts: timeouts });
    const r = await jk.runJellykitTool('qr-generator', { text: 'https://example.com' }, {}, { browserSession: fakeSession(page) });
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.ok(timeouts.length > 0, 'no click was recorded');
    for (const t of timeouts) assert.ok(typeof t === 'number' && t <= 10000, `click timeout ${t}ms is unbounded`);
    fs.unlinkSync(r.out);
  });
  await check('jellykit: qr-generator fails honestly when nothing can download', async () => {
    const page = makeQrFakePage({ control: 'none' });
    const r = await jk.runJellykitTool('qr-generator', { text: 'https://example.com' }, {}, { browserSession: fakeSession(page) });
    assert.strictEqual(r.ok, false, JSON.stringify(r));
    assert.ok(/دانلود/.test(r.error || ''), r.error);
  });

  // === 5. MP4Box: no install route on trixie — ffmpeg is the wired path ===
  await check('mp4box: install script no longer asks apt for gpac and no longer verifies MP4Box', () => {
    const sh = fs.readFileSync(path.join(ROOT, 'scripts/install-extra-tools.sh'), 'utf8');
    const aptLine = (sh.match(/\$SUDO apt-get install -y tesseract-ocr-ara[\s\S]*?\|{2} echo "FORMAT-APT/) || [''])[0];
    assert.ok(aptLine && !aptLine.includes('gpac'), 'gpac not in the format apt line');
    const verifyLoop = (sh.match(/for t in gallery-dl[\s\S]*?done/) || [''])[0];
    assert.ok(verifyLoop && !verifyLoop.includes('MP4Box'), 'MP4Box not in the verify loop');
    assert.ok(sh.includes('MP4 via ffmpeg'), 'ffmpeg is named as the MP4 path');
  });
  await check('mp4box: no code uses MP4Box and the doc records the trixie cause', () => {
    const tf = fs.readFileSync(path.join(ROOT, 'transform.js'), 'utf8');
    assert.ok(!/mp4box/i.test(tf), 'transform.js has no mp4box');
    const doc = fs.readFileSync(path.join(ROOT, 'docs/extra-tools.md'), 'utf8');
    assert.ok(doc.includes('Debian 13 trixie') && doc.includes('ffmpeg is the wired MP4 path'), 'doc records the cause + replacement');
  });

  // === 6. xProfile: public-page OG route (syndication is dead) ===
  await check('x: profile page OG tags return a real profile with results + counts', async () => {
    const html = '<html><head><title>test User (@TestUser) / X</title><meta property="og:type" content="profile"><meta property="og:title" content="test User (@TestUser) on X"><meta property="og:description" content="103 followers · 275 following. Joined Oct 2016. See the latest conversations with @TestUser"><meta property="og:image" content="https://pbs.twimg.com/profile_images/test_400x400.jpg"></head><body></body></html>';
    const r = await social.xProfile('testuser', stubHtmlFetch(html, 200));
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.username, 'TestUser');
    assert.strictEqual(r.name, 'test User');
    assert.strictEqual(r.followers, 103);
    assert.strictEqual(r.following, 275);
    assert.ok(Array.isArray(r.results) && r.results.length === 1, 'results[0] present');
    assert.strictEqual(r.results[0].username, 'TestUser');
  });
  await check('x: missing user (HTTP 404 page) fails honestly as not-found', async () => {
    const r = await social.xProfile('zzznouser99', stubHtmlFetch('<html></html>', 404));
    assert.strictEqual(r.ok, false, JSON.stringify(r));
    assert.ok(/پیدا نشد/.test(r.error || ''), r.error);
  });
  await check('x: bio-link description is kept as the bio, counts honestly null', async () => {
    const html = '<html><head><title>Elon Musk (@elonmusk) / X</title><meta property="og:type" content="profile"><meta property="og:title" content="Elon Musk (@elonmusk) on X"><meta property="og:description" content="https://t.co/ZdBx5WABYx"><meta property="og:image" content="https://pbs.twimg.com/profile_images/x_400x400.jpg"></head><body></body></html>';
    const r = await social.xProfile('elonmusk', stubHtmlFetch(html, 200));
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.bio, 'https://t.co/ZdBx5WABYx');
    assert.strictEqual(r.followers, null);
  });

  // === 7. Umbrella counts (cleanup added a real dispatch path) ===
  await check('umbrella: server.js has 4 runSkillLive sites and 3 needsConfirm sites (cleanup is the extra one)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    assert.strictEqual((src.match(/await runSkillLive\(/g) || []).length, 4);
    assert.strictEqual((src.match(/if \(r\.needsConfirm\) \{/g) || []).length, 3);
  });

  console.log(`\nbugsweep: ${pass} passed, ${fail} failed, ${skipped} skipped (tmp: ${TMP})`);
  if (fail) { console.log('FAILED:', failures.join(' | ')); process.exit(1); }
})().catch((e) => { console.error('bugsweep crashed:', e); process.exit(1); });

// --- helpers ---------------------------------------------------------------
function stubHtmlFetch(html, status) {
  return async () => ({ ok: status === 200, status, text: async () => html, json: async () => { throw new Error('not json'); } });
}
function fakeSession(page) {
  return { open: async () => ({ ok: true }), _page: () => page, close: async () => {} };
}
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
// Role-aware fake page: getByRole distinguishes button vs link, and the
// download only fires when the RIGHT control is clicked (the old fake
// returned a button for any role, so it could not reproduce the QR bug).
function makeQrFakePage({ control, clickTimeouts }) {
  const state = { downloadFired: false };
  const mkRoleLoc = (role, nameRe) => ({
    first: () => mkRoleLoc(role, nameRe),
    count: async () => {
      if (control === 'button' && role === 'button' && /download/i.test(String(nameRe))) return 1;
      if (control === 'link' && role === 'link' && /download/i.test(String(nameRe))) return 1;
      return 0;
    },
    click: async (opts) => {
      if (clickTimeouts) clickTimeouts.push(opts && opts.timeout);
      if ((control === 'button' && role === 'button') || (control === 'link' && role === 'link')) state.downloadFired = true;
    },
  });
  return {
    locator: (sel) => {
      const loc = {
        first: () => loc,
        count: async () => {
          if (sel === 'textarea:not([readonly])') return 1;
          if (sel === 'a[download]') return control === 'anchor' ? 1 : 0;
          return 0;
        },
        fill: async () => {},
        click: async (opts) => {
          if (clickTimeouts) clickTimeouts.push(opts && opts.timeout);
          if (control === 'anchor') state.downloadFired = true;
        },
      };
      return loc;
    },
    getByRole: (role, { name } = {}) => mkRoleLoc(role, name),
    evaluate: async () => '',
    waitForSelector: async () => {},
    waitForEvent: async (ev) => {
      if (ev !== 'download') return null;
      for (let i = 0; i < 60; i++) {
        if (state.downloadFired) return { suggestedFilename: () => 'qr.png', saveAs: async (out) => fs.writeFileSync(out, PNG_1X1) };
        await new Promise((r) => setTimeout(r, 50));
      }
      return null;
    },
  };
}
// Extract probeOneModel + probeModels from server.js and run them in a vm
// with a scripted fetch: the primary returns the given statuses in order,
// the fallback model always answers. Returns the probed primary + how
// many times the primary was tried.
async function runProbeScenario(primaryStatuses) {
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const extract = (marker) => {
    const start = src.indexOf(marker);
    assert.ok(start >= 0, `function not found: ${marker}`);
    let depth = 0; let i = src.indexOf('{', start);
    for (; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
    }
    throw new Error(`unbalanced braces in ${marker}`);
  };
  const code = extract('async function probeOneModel') + '\n' + extract('async function probeModels');
  let callsForPrimary = 0;
  const queue = [...primaryStatuses];
  const sandbox = {
    console,
    setTimeout, clearTimeout, AbortController, Date,
    GEMINI_BASE_URL: 'https://example.invalid/v1',
    GEMINI_API_KEY: 'k1', GEMINI_API_KEY_2: '',
    GEMINI_MODEL: 'gemini-3-flash-preview',
    GEMINI_FALLBACK_MODEL: 'gemini-2.0-flash',
    DEAD_GEMINI_MODELS: [],
    PROBE_DEAD: new Set(),
    MODEL_CANDIDATES: ['gemini-3-flash-preview', 'gemini-2.0-flash'],
    MODEL_PROBE: { ran: false, results: [], primary: null, onlyLite: false, at: null },
    MODEL_LATENCY: {},
    sleep: async () => {},
    recordModelLatency: () => {},
    fetch: async (_url, opts) => {
      const body = JSON.parse(opts.body || '{}');
      if (body.model === 'gemini-3-flash-preview') {
        callsForPrimary++;
        const status = queue.length ? queue.shift() : 500;
        if (status === 200) return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'pong' } }] }) };
        return { ok: false, status, json: async () => ({}) };
      }
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'pong' } }] }) };
    },
  };
  // __run must live INSIDE the vm code: probeModels assigns the vm's
  // own PROBED_PRIMARY var, and a host-defined function could not see
  // it. The fetch stub is host-defined, so it can still count calls
  // via the host closure.
  vm.createContext(sandbox);
  const fnSrc = `var PROBED_PRIMARY = null;\n${code}\n(async () => { await probeModels(); return { primary: PROBED_PRIMARY }; })()`;
  const r = await vm.runInContext(fnSrc, sandbox);
  return { primary: r.primary, callsForPrimary };
}
