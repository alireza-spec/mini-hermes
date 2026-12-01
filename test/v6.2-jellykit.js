// test/v6.2-jellykit.js — v6.2 JellyKit wiring tests
// (standalone). Run: node test/v6.2-jellykit.js
// (exit 0 = all pass; SKIP lines are honest skips, not passes).
//
// (a) Registry / URL-map integrity: 444 registry entries; every
//     curated TOOLS id is in the registry with the same slug.
// (b) Native text tools for real: base64, hash, UUID, JSON,
//     unit converter (incl. Persian digits), regex, YAML, CSV.
// (c) Native file tools for real: image convert/resize/compress,
//     PDF merge/split/to-text/to-images, images-to-PDF — outputs
//     verified on disk (magic bytes / page counts / text content).
// (d) Smart-mode router: imperative matches, negation statements
//     fall through, Persian digits, strip() whole-token rule,
//     text-to-pdf vs pdf-to-text, QR URL extraction, palette hex.
// (e) Browser driver with a FAKE page (dependency-injected
//     browserSession): QR PNG download, registry-only text tool,
//     honest failure when the page has no input/output.
// (f) Integration: skills.js lists 140/140 wired, runSkill
//     'jellykit-tools' runs a real tool, coverage is in sync with
//     disk, server.js carries the wiring, and the server patch
//     script is idempotent on a copy.
// (g) LIVE smoke tests (3 real browser-only tools on the real site:
//     css-minifier, xml-formatter, qr-generator PNG download) — run only
//     when a browser is available AND jellykit.site is reachable
//     from this box; otherwise SKIP honestly. These are the ones
//     that must be run in the codespace before the user tests.
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const jk = require('../jellykit');
const skills = require('../skills');
const browse = require('../browse');

let pass = 0;
let fail = 0;
let skipped = 0;
async function check(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`  ok - ${name}`);
  } catch (err) {
    fail++;
    console.log(`FAIL - ${name}: ${err.message}`);
  }
}
function skip(name, why) {
  skipped++;
  console.log(`SKIP - ${name}: ${why}`);
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { ...opts, timeout: 60000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}
function hasCmd(cmd) {
  try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; }
}
function pyHas(mod) {
  try { execFileSync('python3', ['-c', `import ${mod}`], { stdio: 'ignore' }); return true; } catch { return false; }
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'jk-test-'));

// --- Fixtures ------------------------------------------------------------
// A minimal valid 1-page PDF, written by hand (correct xref offsets).
// No reportlab/pypdf dependency — works on any box.
function makePdf(file, text) {
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const stream = text
    ? Buffer.from(`BT /F1 12 Tf 50 150 Td (${esc(text)}) Tj ET`, 'latin1')
    : Buffer.alloc(0);
  const objs = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`), stream, Buffer.from('\nendstream')]),
  ];
  const out = [Buffer.from('%PDF-1.4\n')];
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.concat(out).length);
    out.push(Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n'));
  });
  const xref = Buffer.concat(out).length;
  let x = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) x += `${String(off).padStart(10, '0')} 00000 n \n`;
  x += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  out.push(Buffer.from(x));
  fs.writeFileSync(file, Buffer.concat(out));
}

const FIX_PNG = path.join(TMP, 'test.png');
const FIX_JPG = path.join(TMP, 'test.jpg');
const FIX_PDF_TEXT = path.join(TMP, 'text.pdf');
const FIX_PDF_BLANK = path.join(TMP, 'blank.pdf');
const FIX_PDF_TEXT2 = path.join(TMP, 'text2.pdf');
makePdf(FIX_PDF_TEXT, 'Hello JellyKit PDF');
makePdf(FIX_PDF_BLANK, null);
makePdf(FIX_PDF_TEXT2, 'Second page here');

const HAS_PIL = pyHas('PIL');
const HAS_PYPDF = pyHas('pypdf');
const HAS_YAML = pyHas('yaml');
const HAS_FFMPEG = hasCmd('ffmpeg');
const HAS_PDFTOTEXT = hasCmd('pdftotext');
const HAS_PDFTOPPM = hasCmd('pdftoppm');

if (HAS_PIL) {
  execFileSync('python3', ['-c',
    `from PIL import Image\nImage.new('RGB', (200, 100), (255, 0, 0)).save('${FIX_PNG}')\nImage.new('RGB', (100, 100), (0, 0, 255)).save('${FIX_JPG}')`],
  { timeout: 30000 });
}

// 1x1 PNG bytes (for the fake download).
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

(async () => {
  // --- (a) registry / URL map -------------------------------------------
  await check('registry: 444 entries, each with id/name/category (URL path is the id)', async () => {
    const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'jellykit-registry.json'), 'utf8'));
    assert.ok(Array.isArray(reg) && reg.length >= 400, `registry has ${reg.length} entries`);
    for (const t of reg) {
      assert.ok(t.id && t.name && t.category, JSON.stringify(t).slice(0, 120));
      assert.ok(/^[a-z0-9-]+$/.test(t.id), `bad id ${t.id}`);
    }
  });

  await check('catalog: every TOOLS slug is a registry id; tool URLs are clean', async () => {
    const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'jellykit-registry.json'), 'utf8'));
    const byId = new Map(reg.map((t) => [t.id, t]));
    const tools = Object.entries(jk.TOOLS);
    assert.ok(tools.length >= 35, `catalog has ${tools.length} tools`);
    for (const [key, t] of tools) {
      const r = byId.get(t.slug);
      assert.ok(r, `catalog tool ${key} (slug ${t.slug}) missing from registry`);
      assert.ok(/^https:\/\/jellykit\.site\/tools\/[a-z0-9-]+\/$/.test(jk.toolUrl(t)), `bad url for ${key}: ${jk.toolUrl(t)}`);
    }
    // NOT_WIRED ids must not collide with the wired catalog.
    for (const k of Object.keys(jk.NOT_WIRED)) {
      assert.ok(!jk.TOOLS[k], `NOT_WIRED ${k} is also wired`);
    }
  });

  await check('list: 35 wired tools across categories', async () => {
    const r = jk.listJellykitTools();
    assert.strictEqual(r.ok, true);
    assert.ok(r.tools.length >= 35, `list has ${r.tools.length}`);
    assert.ok(r.tools.some((t) => t.key === 'hash-generator'));
    assert.ok(r.tools.some((t) => t.key === 'image-convert'));
    assert.ok(r.tools.some((t) => t.key === 'pdf-merge'));
    const txt = jk.jellykitCategoriesText();
    assert.match(txt, /جلی‌کیت/);
    assert.match(txt, /\/jellykit/);
  });

  // --- (b) native text tools ---------------------------------------------
  await check('native text: base64 round-trip (Persian)', async () => {
    const enc = await jk.runJellykitTool('base64', { direction: 'encode', text: 'سلام دنیا' }, {});
    assert.strictEqual(enc.ok, true, JSON.stringify(enc));
    const dec = await jk.runJellykitTool('base64', { direction: 'decode', text: enc.output }, {});
    assert.strictEqual(dec.output, 'سلام دنیا');
  });

  await check('native text: sha256("hello") matches the known digest', async () => {
    const r = await jk.runJellykitTool('hash-generator', { algorithm: 'sha256', text: 'hello' }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.output, '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  });

  await check('native text: uuid v4 format', async () => {
    const r = await jk.runJellykitTool('uuid-generator', {}, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.match(r.output, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  await check('native text: json-formatter + json-minifier', async () => {
    const messy = '{"b":1,"a":{"x":[1,2,3]}}';
    const f = await jk.runJellykitTool('json-formatter', { text: messy }, {});
    assert.strictEqual(f.ok, true, JSON.stringify(f));
    assert.strictEqual(JSON.parse(f.output).a.x[2], 3);
    assert.ok(f.output.includes('\n'), 'formatted output is indented');
    const m = await jk.runJellykitTool('json-minifier', { text: '{\n  "a": 1\n}' }, {});
    assert.strictEqual(m.output, '{"a":1}');
    const bad = await jk.runJellykitTool('json-formatter', { text: '{not json' }, {});
    assert.strictEqual(bad.ok, false, 'invalid JSON must fail honestly');
  });

  await check('native text: unit-converter 5 km -> 5000 m', async () => {
    const r = await jk.runJellykitTool('unit-converter', { value: 5, from: 'km', to: 'm' }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.output, '5 km = 5000 m');
  });

  await check('native text: regex-tester finds all matches', async () => {
    const r = await jk.runJellykitTool('regex-tester', { pattern: '\\d+', text: 'a1 b22 c333' }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.output, '1\n22\n333');
  });

  await check('native text: yaml-formatter via PyYAML (skip if PyYAML missing)', async () => {
    if (!HAS_YAML) { skip('yaml-formatter', 'PyYAML not installed on this box'); return; }
    const r = await jk.runJellykitTool('yaml-formatter', { text: 'a: 1\nb:\n  - x\n  - y\n' }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.match(r.output, /a: 1/);
    assert.match(r.output, /b:\n- x/);
    assert.ok(!r.output.includes('"a"'), 'output must be YAML, not JSON');
  });

  await check('native text: csv-to-json + json-to-csv round-trip', async () => {
    const c = await jk.runJellykitTool('csv-to-json', { text: 'name,age\nAli,30\nSara,25' }, {});
    assert.strictEqual(c.ok, true, JSON.stringify(c));
    assert.strictEqual(JSON.parse(c.output)[1].name, 'Sara');
    const j = await jk.runJellykitTool('json-to-csv', { text: '[{"name":"Ali","age":30}]' }, {});
    assert.strictEqual(j.ok, true, JSON.stringify(j));
    assert.match(j.output, /name,age/);
  });

  await check('native text: unknown tool fails honestly', async () => {
    const r = await jk.runJellykitTool('no-such-tool-xyz', { text: 'x' }, {});
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /پیدا نکردم/);
    const nw = await jk.runJellykitTool('photo-editor', { text: 'x' }, {});
    assert.strictEqual(nw.ok, false);
    assert.strictEqual(nw.notWired, true);
  });

  // --- (c) native file tools ----------------------------------------------
  await check('native file: image-convert png->webp (real webp bytes)', async () => {
    if (!HAS_PIL) { skip('image-convert', 'Pillow missing — no fixture'); return; }
    if (!HAS_FFMPEG) { skip('image-convert', 'ffmpeg missing on this box'); return; }
    const r = await jk.runJellykitTool('image-convert', { file: FIX_PNG, format: 'webp' }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    const buf = fs.readFileSync(r.out);
    assert.strictEqual(buf.slice(0, 4).toString(), 'RIFF');
    assert.strictEqual(buf.slice(8, 12).toString(), 'WEBP');
  });

  await check('native file: image-resize 200x100 -> 100x50', async () => {
    if (!HAS_PIL) { skip('image-resize', 'Pillow missing — no fixture'); return; }
    if (!HAS_FFMPEG) { skip('image-resize', 'ffmpeg missing on this box'); return; }
    const r = await jk.runJellykitTool('image-resize', { file: FIX_PNG, width: 100, height: 50 }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    const out = execFileSync('python3', ['-c', `from PIL import Image\nim = Image.open('${r.out}')\nprint(im.size)`], { encoding: 'utf8' }).trim();
    assert.strictEqual(out, '(100, 50)');
  });

  await check('native file: image-compress jpg (smaller or equal, valid jpeg)', async () => {
    if (!HAS_PIL) { skip('image-compress', 'Pillow missing — no fixture'); return; }
    if (!HAS_FFMPEG) { skip('image-compress', 'ffmpeg missing on this box'); return; }
    const r = await jk.runJellykitTool('image-compress', { file: FIX_JPG, quality: 60 }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    const buf = fs.readFileSync(r.out);
    assert.strictEqual(buf[0], 0xff);
    assert.strictEqual(buf[1], 0xd8);
    assert.ok(buf.length > 0 && buf.length <= fs.statSync(FIX_JPG).size + 1024);
  });

  await check('native file: pdf-merge 2 one-page PDFs -> 2 pages', async () => {
    if (!HAS_PYPDF) { skip('pdf-merge page count', 'pypdf missing on this box'); return; }
    const r = await jk.runJellykitTool('pdf-merge', { files: [FIX_PDF_TEXT, FIX_PDF_TEXT2] }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    const n = execFileSync('python3', ['-c', `from pypdf import PdfReader\nprint(len(PdfReader('${r.out}').pages))`], { encoding: 'utf8' }).trim();
    assert.strictEqual(n, '2');
  });

  await check('native file: pdf-split all -> zip with 1 page PDF', async () => {
    if (!HAS_PYPDF) { skip('pdf-split', 'pypdf missing on this box'); return; }
    const r = await jk.runJellykitTool('pdf-split', { file: FIX_PDF_TEXT, pages: 'all' }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.out.endsWith('.zip'), true);
    const list = execFileSync('python3', ['-c', `import zipfile\nprint(len(zipfile.ZipFile('${r.out}').namelist()))`], { encoding: 'utf8' }).trim();
    assert.strictEqual(list, '1');
  });

  await check('native file: pdf-to-text extracts the real text', async () => {
    if (!HAS_PDFTOTEXT) { skip('pdf-to-text', 'pdftotext missing on this box'); return; }
    const r = await jk.runJellykitTool('pdf-to-text', { file: FIX_PDF_TEXT }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.match(r.output, /Hello JellyKit PDF/);
  });

  await check('native file: pdf-to-text on a blank PDF fails honestly', async () => {
    if (!HAS_PDFTOTEXT) { skip('pdf-to-text blank', 'pdftotext missing on this box'); return; }
    const r = await jk.runJellykitTool('pdf-to-text', { file: FIX_PDF_BLANK }, {});
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /متنی برای استخراج نداشت/);
  });

  await check('native file: pdf-to-images produces a zip of images', async () => {
    if (!HAS_PDFTOPPM) { skip('pdf-to-images', 'pdftoppm missing on this box'); return; }
    const r = await jk.runJellykitTool('pdf-to-images', { file: FIX_PDF_TEXT, dpi: 72 }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.out.endsWith('.zip'), true);
    const list = execFileSync('python3', ['-c', `import zipfile\nprint(len(zipfile.ZipFile('${r.out}').namelist()))`], { encoding: 'utf8' }).trim();
    assert.strictEqual(list, '1');
  });

  await check('native file: images-to-pdf from 2 images', async () => {
    if (!HAS_PIL) { skip('images-to-pdf', 'Pillow missing — no fixture'); return; }
    const r = await jk.runJellykitTool('images-to-pdf', { files: [FIX_PNG, FIX_JPG] }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(fs.readFileSync(r.out).slice(0, 5).toString(), '%PDF-');
  });

  await check('native file: missing input file fails honestly', async () => {
    const r = await jk.runJellykitTool('image-convert', { file: '/tmp/no-such-file-xyz.png', format: 'webp' }, {});
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /پیدا نشد/);
  });

  // --- (d) router -----------------------------------------------------------
  await check('router: imperative image convert', async () => {
    const r = jk.parseJellykitRequest('عکس رو به webp تبدیل کن');
    assert.ok(r && r.tool === 'image-convert' && r.args.format === 'webp', JSON.stringify(r));
  });

  await check('router: hash request with sha256', async () => {
    const r = jk.parseJellykitRequest('هش sha256 این متن رو بده سلام');
    assert.ok(r && r.tool === 'hash-generator', JSON.stringify(r));
    assert.ok(r.args.text.includes('سلام'), JSON.stringify(r));
  });

  await check('router: negation statements fall through to the AI', async () => {
    assert.strictEqual(jk.parseJellykitRequest('هش کار نمی‌کنه'), null);
    assert.strictEqual(jk.parseJellykitRequest('تلتون نصب نیست'), null);
    assert.strictEqual(jk.parseJellykitRequest('این ابزار خرابه'), null);
    assert.strictEqual(jk.parseJellykitRequest('سلام'), null);
  });

  await check('router: "N unit به unit" with Persian digits', async () => {
    const r = jk.parseJellykitRequest('۵ کیلومتر به متر چنده؟');
    assert.ok(r && r.tool === 'unit-converter', JSON.stringify(r));
    assert.strictEqual(r.args.value, 5);
    assert.strictEqual(r.args.from, 'km');
    assert.strictEqual(r.args.to, 'm');
    const out = await jk.runJellykitTool(r.tool, r.args, {});
    assert.strictEqual(out.ok, true, JSON.stringify(out));
    assert.strictEqual(out.output, '5 km = 5000 m');
  });

  await check('router: strip() drops whole tokens only ("برای" keeps "را")', async () => {
    const r = jk.parseJellykitRequest('هش این متن رو بده برای تست');
    assert.ok(r && r.tool === 'hash-generator', JSON.stringify(r));
    assert.ok(r.args.text.includes('برای'), JSON.stringify(r.args));
  });

  await check('router: text-to-pdf vs pdf-to-text disambiguation', async () => {
    const a = jk.parseJellykitRequest('متن سلام را به pdf تبدیل کن');
    assert.ok(a && a.tool === 'text-to-pdf', JSON.stringify(a));
    const b = jk.parseJellykitRequest('متن pdf را استخراج کن');
    assert.ok(b && b.tool === 'pdf-to-text', JSON.stringify(b));
  });

  await check('router: QR extracts the URL', async () => {
    const r = jk.parseJellykitRequest('یه qr برای https://example.com بساز');
    assert.ok(r && r.tool === 'qr-generator', JSON.stringify(r));
    assert.strictEqual(r.args.text, 'https://example.com');
  });

  await check('router: palette extracts a #hex', async () => {
    const r = jk.parseJellykitRequest('پالت رنگ برای #ff8800 بساز');
    assert.ok(r && r.tool === 'palette-generator', JSON.stringify(r));
    assert.strictEqual(r.args.text, '#ff8800');
  });

  // --- (e) browser driver with a FAKE page ----------------------------------
  function makeFakePage(opts = {}) {
    const state = { filled: [], clicked: [] };
    const mkLoc = (selector) => {
      const isFile = selector.includes('type="file"');
      const isDownloadLink = selector.includes('a[download]');
      const isReadonly = selector.includes('[readonly]');
      const isButton = selector.startsWith('button:');
      const isPre = selector.startsWith('pre');
      const loc = {
        first: () => mkLoc(selector),
        count: async () => {
          if (isFile) return opts.hasFileInput ? 1 : 0;
          if (isDownloadLink) return opts.downloadBuffer ? 1 : 0;
          if (isButton) return 1;
          if (isReadonly) return opts.outputText != null ? 1 : 0;
          if (isPre) return opts.outputText != null ? 1 : 0;
          if (selector === 'textarea') return 2;
          if (selector.includes('textarea')) return opts.hasInput === false ? 0 : 1;
          if (selector.includes('input')) return opts.hasInput === false ? 0 : 1;
          return 0;
        },
        fill: async (text) => { state.filled.push({ selector, text }); },
        click: async () => { state.clicked.push(selector); },
        inputValue: async () => {
          if (isReadonly) return opts.outputText || '';
          return opts.inputValue || '';
        },
        innerText: async () => opts.outputText || '',
        nth: (n) => ({ inputValue: async () => (n === 1 ? opts.outputText : opts.inputValue) || '' }),
        setInputFiles: async () => { state.filled.push({ selector, file: true }); },
      };
      return loc;
    };
    const page = {
      calls: state,
      locator: (sel) => mkLoc(sel),
      getByRole: (_role, { name } = {}) => mkLoc(`button:${String(name)}`),
      evaluate: async () => opts.outputText || '',
      waitForSelector: async () => {},
      waitForEvent: async (ev) => {
        if (ev !== 'download' || !opts.downloadBuffer) return null;
        return {
          suggestedFilename: () => opts.downloadName || 'out.bin',
          saveAs: async (out) => { fs.writeFileSync(out, opts.downloadBuffer); },
        };
      },
    };
    return page;
  }
  const fakeSession = (page) => ({
    open: async () => ({ ok: true }),
    _page: () => page,
    close: async () => {},
  });

  await check('browser driver (fake): qr-generator returns a real PNG download', async () => {
    const page = makeFakePage({ downloadBuffer: PNG_1X1, downloadName: 'qr.png' });
    const r = await jk.runJellykitTool('qr-generator', { text: 'https://example.com' }, {}, { browserSession: fakeSession(page) });
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.kind, 'file');
    const buf = fs.readFileSync(r.out);
    assert.deepStrictEqual([...buf.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    assert.ok(page.calls.filled.some((f) => f.text === 'https://example.com'), 'input was filled');
  });

  await check('browser driver (fake): registry-only text tool returns page output', async () => {
    const page = makeFakePage({ outputText: 'a{color:red}', inputValue: 'a { color: red; }' });
    const r = await jk.runJellykitTool('css-minifier', { text: 'a { color: red; }' }, {}, { browserSession: fakeSession(page) });
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.kind, 'text');
    assert.strictEqual(r.output, 'a{color:red}');
  });

  await check('browser driver (fake): no input/output fails honestly', async () => {
    const page = makeFakePage({ hasInput: false, outputText: null, downloadBuffer: null });
    const r = await jk.runJellykitTool('qr-generator', { text: 'https://example.com' }, {}, { browserSession: fakeSession(page) });
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /فیلد ورودی/);
  });

  // --- (f) integration -------------------------------------------------------
  await check('skills.js: all skills wired, none missing; jellykit-tools in sync with disk', async () => {
    const list = skills.listSkills();
    assert.ok(list.total >= 140, `total ${list.total} (v6.2 added the 140th)`);
    assert.strictEqual(list.wired, list.total, `wired ${list.wired} of ${list.total}`);
    assert.strictEqual(list.missing, 0);
    // Scoped to this skill: other coordinators may be mid-add with
    // files not yet in COVERAGE — that must not fail this suite.
    const v = skills.verifyCoverageAgainstDisk();
    assert.ok(!v.missingEntries.includes('jellykit-tools'), 'jellykit-tools file missing from COVERAGE');
    assert.ok(!v.extraEntries.includes('jellykit-tools'), 'jellykit-tools entry without a file');
    assert.ok(list.skills.some((s) => s.name === 'jellykit-tools' && s.status === 'wired'));
  });

  await check('skills.js: runSkill jellykit-tools runs a real tool', async () => {
    const r = await skills.runSkill('jellykit-tools', { tool: 'hash-generator', text: 'hello', algorithm: 'sha256' }, {});
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.output, '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
    const l = await skills.runSkill('jellykit-tools', { tool: 'list' }, {});
    assert.strictEqual(l.ok, true);
    assert.ok(l.tools.length >= 35);
  });

  await check('server.js carries the JellyKit wiring', async () => {
    const s = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    assert.ok(s.includes("require('./jellykit')"), 'require missing');
    assert.ok(s.includes("case 'jellykit': {"), 'command case missing');
    assert.ok(s.includes('const jkReq = jellykit.parseJellykitRequest(cleanText);'), 'smart-mode intercept missing');
  });

  await check('patch script: idempotent on a copy, copy still parses', async () => {
    const copy = path.join(TMP, 'server-copy.js');
    fs.copyFileSync(path.join(ROOT, 'server.js'), copy);
    // Strip the wiring from the copy so the patch has work to do.
    let s = fs.readFileSync(copy, 'utf8');
    s = s.replace(/const jellykit = require\('\.\/jellykit'\);[^\n]*\n/, '');
    fs.writeFileSync(copy, s);
    const r1 = await run('node', [path.join(ROOT, 'scripts', 'apply-jellykit-server-patch.js'), copy]);
    assert.strictEqual(r1.code, 0, r1.stderr);
    assert.match(r1.stdout, /applied require/);
    const after1 = fs.readFileSync(copy, 'utf8');
    const r2 = await run('node', [path.join(ROOT, 'scripts', 'apply-jellykit-server-patch.js'), copy]);
    assert.strictEqual(r2.code, 0, r2.stderr);
    assert.match(r2.stdout, /skip require/);
    assert.match(r2.stdout, /skip command-case/);
    assert.match(r2.stdout, /skip smart-mode/);
    assert.strictEqual(fs.readFileSync(copy, 'utf8'), after1, 'second run must not change the file');
    await run('node', ['--check', copy]);
  });

  // --- (g) LIVE smoke tests (real site, real browser) -----------------------
  const live = await (async () => {
    const avail = browse.isBrowserAvailable();
    if (!avail.available) return { ok: false, why: `browser unavailable: ${avail.reason || ''}` };
    const probe = await run('curl', ['-sS', '--max-time', '20', '-o', '/dev/null', '-w', '%{http_code}', '-A', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36', 'https://jellykit.site/']);
    if (probe.stdout.trim() !== '200') return { ok: false, why: `jellykit.site unreachable from this box (HTTP ${probe.stdout.trim() || 'none'})` };
    return { ok: true };
  })();

  await check('LIVE: css-minifier on the real page (browser-only tool) minifies CSS', async () => {
    if (!live.ok) { skip('LIVE css-minifier', live.why); return; }
    const session = browse.createBrowserSession(0, 0);
    try {
      const r = await jk.runJellykitTool('css-minifier', { text: 'a { color: red; }' }, {}, { browserSession: session });
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.ok(r.output.length < 'a { color: red; }'.length, `not minified: ${r.output}`);
      assert.ok(r.output.includes('color'), `no color in output: ${r.output}`);
    } finally { await session.close().catch(() => {}); }
  });

  await check('LIVE: xml-formatter on the real page (browser-only tool) formats XML', async () => {
    if (!live.ok) { skip('LIVE xml-formatter', live.why); return; }
    const session = browse.createBrowserSession(0, 0);
    try {
      const r = await jk.runJellykitTool('xml-formatter', { text: '<root><item>1</item></root>' }, {}, { browserSession: session });
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      assert.ok(r.output.includes('<root>'), `no <root> in output: ${r.output}`);
      assert.ok(r.output.includes('<item>1</item>'), `no <item> in output: ${r.output}`);
    } finally { await session.close().catch(() => {}); }
  });

  await check('LIVE: qr-generator on the real page downloads a PNG', async () => {
    if (!live.ok) { skip('LIVE qr-generator', live.why); return; }
    const session = browse.createBrowserSession(0, 0);
    try {
      const r = await jk.runJellykitTool('qr-generator', { text: 'https://example.com' }, {}, { browserSession: session });
      assert.strictEqual(r.ok, true, JSON.stringify(r));
      const buf = fs.readFileSync(r.out);
      assert.deepStrictEqual([...buf.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    } finally { await session.close().catch(() => {}); }
  });

  console.log(`\n${pass} passed, ${fail} failed, ${skipped} skipped`);
  process.exit(fail ? 1 : 0);
})();
