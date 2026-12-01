// fileintake.js — universal file input: identify + parse ANY incoming file.
// Mini-Hermes per-format sweep 2026-12-02.
// Rule: never reject a file with a bare "unsupported" — identify it, parse what
// can be parsed, and return honest { ok:false, reason } with the cause when a
// family has no light tool. Every success carries evidence (chars, rows, facts).
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const formats = require('./formats');

function run(argv, opts) {
  const o = opts || {};
  return new Promise((resolve) => {
    execFile(argv[0], argv.slice(1), { timeout: o.timeoutMs || 60000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

const TEXT_EXTS = new Set(['txt', 'md', 'markdown', 'json', 'jsonl', 'csv', 'tsv', 'log', 'srt', 'vtt', 'ass', 'ssa', 'sbv', 'lrc', 'py', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'html', 'htm', 'css', 'scss', 'xml', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'sh', 'bash', 'sql', 'tex', 'rtf', 'c', 'h', 'cpp', 'hpp', 'cc', 'cs', 'java', 'kt', 'go', 'rs', 'rb', 'php', 'swift', 'lua', 'pl', 'r', 'scala', 'dart', 'vue', 'svelte', 'diff', 'patch']);
const SUB_EXTS = new Set(['srt', 'vtt', 'ass', 'ssa', 'sbv', 'lrc']);
const IMG_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'svg', 'heic', 'avif', 'ico']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'flac', 'ogg', 'opus', 'm4a', 'aac', 'wma', 'mid', 'midi']);
const VIDEO_EXTS = new Set(['mp4', 'mkv', 'webm', 'mov', 'avi', 'flv', 'wmv', 'm4v', '3gp', 'mpg', 'mpeg']);
const ARCH_EXTS = new Set(['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'lz4']);
const MODEL_EXTS = new Set(['gltf', 'glb', 'obj', 'stl', 'fbx', 'dae', 'ply', '3mf', 'usdz']);
const FONT_EXTS = new Set(['ttf', 'otf', 'woff', 'woff2']);

function extOf(name) {
  return String(name || '').split('.').pop().toLowerCase();
}

function familyOf(ext) {
  if (TEXT_EXTS.has(ext)) return SUB_EXTS.has(ext) ? 'subtitle' : 'text';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'epub') return 'epub';
  if (ext === 'mobi' || ext === 'azw3' || ext === 'chm') return 'ebook-legacy';
  if (ext === 'djvu' || ext === 'djv') return 'djvu';
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx') return 'xlsx';
  if (ext === 'pptx') return 'pptx';
  if (ext === 'xls') return 'xls';
  if (ext === 'odt' || ext === 'ods' || ext === 'odp') return 'odf';
  if (ext === 'doc' || ext === 'xls' || ext === 'ppt') return 'office-legacy';
  if (IMG_EXTS.has(ext)) return 'image';
  if (AUDIO_EXTS.has(ext)) return ext === 'mid' || ext === 'midi' ? 'midi' : 'audio';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (ARCH_EXTS.has(ext)) return 'archive';
  if (MODEL_EXTS.has(ext)) return 'model';
  if (FONT_EXTS.has(ext)) return 'font';
  if (ext === 'apk') return 'apk';
  if (ext === 'iso' || ext === 'img') return 'iso';
  if (ext === 'torrent') return 'torrent';
  if (ext === 'db' || ext === 'sqlite' || ext === 'sqlite3') return 'sqlite';
  if (ext === 'html' || ext === 'htm') return 'text';
  return 'unknown';
}

async function identifyFile(filePath, name, mime) {
  const ext = extOf(name || filePath);
  const family = familyOf(ext);
  let magic = '';
  try {
    const r = await run(['file', '--mime-type', '-b', filePath], { timeoutMs: 15000 });
    magic = (r.stdout || '').trim();
  } catch { magic = ''; }
  let size = 0;
  try { size = fs.statSync(filePath).size; } catch { size = 0; }
  return { ok: true, ext, family, mime: mime || magic || '', size, name: name || path.basename(filePath) };
}

function readTextHead(file, maxBytes) {
  const buf = fs.readFileSync(file);
  const head = buf.subarray(0, maxBytes || 200000).toString('utf8');
  const lines = head.split('\n');
  return { chars: buf.length, headChars: head.length, lines: lines.length, head: head.slice(0, 4000) };
}

async function parseOfficeZip(file, kind) {
  // xlsx/pptx are zips: pull readable text from sharedStrings / slide XML (stdlib only).
  const script = [
    'import sys, zipfile, re',
    'z = zipfile.ZipFile(sys.argv[1])',
    'names = z.namelist()',
    'out = []',
    'for n in names:',
    '    if n.endswith(".xml") and ("sharedStrings" in n or "/slides/slide" in n):',
    '        try:',
    '            t = z.read(n).decode("utf-8", "ignore")',
    '            t = re.sub(r"<[^>]+>", " ", t)',
    '            t = re.sub(r"\\s+", " ", t).strip()',
    '            if t: out.append(t[:20000])',
    '        except Exception:',
    '            pass',
    'print("\\n".join(out)[:20000])',
    'print("---PARTS---")',
    'print("\\n".join(names[:80]))',
  ].join('\n');
  const r = await run(['python3', '-c', script, file], { timeoutMs: 60000 });
  if (r.err && !r.stdout) return { ok: false, error: 'خواندن فایل آفیس نشد.' };
  const parts = (r.stdout || '').split('---PARTS---');
  const text = (parts[0] || '').trim();
  const partList = ((parts[1] || '').trim().split('\n').filter(Boolean));
  return { ok: true, kind, chars: text.length, text: text.slice(0, 4000), parts: partList.length, partNames: partList.slice(0, 20) };
}

async function sofficeToText(filePath) {
  if (!(await formats.which('soffice'))) return { ok: false, missing: true, tool: 'soffice', error: 'LibreOffice نصب نیست.' };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lo-'));
  await run(['soffice', '--headless', '--convert-to', 'txt', '--outdir', tmp, filePath], { timeoutMs: 120000 });
  const outTxt = path.join(tmp, `${path.basename(filePath, path.extname(filePath))}.txt`);
  try {
    const text = fs.readFileSync(outTxt, 'utf8');
    return { ok: true, text, chars: text.length };
  } catch { return { ok: false, error: 'تبدیل با LibreOffice نشد.' }; }
}

async function parseFile(filePath, opts) {
  const o = opts || {};
  const id = await identifyFile(filePath, o.name, o.mime);
  const onP = o.onProgress;
  const startedAt = o.startedAt || Date.now();
  const emit = (phase, detail) => formats.emit(onP, phase, detail, startedAt);
  const base = { file: filePath, name: id.name, ext: id.ext, family: id.family, size: id.size };
  try {
    switch (id.family) {
      case 'text': {
        emit('working', 'خواندن فایل متنی…');
        const t = readTextHead(filePath);
        return { ok: true, ...base, kind: 'text', lines: t.lines, chars: t.chars, preview: t.head };
      }
      case 'subtitle': {
        emit('working', 'خواندن زیرنویس…');
        const t = readTextHead(filePath);
        const cues = (t.head.match(/-->/g) || []).length;
        return { ok: true, ...base, kind: 'subtitle', lines: t.lines, cues, chars: t.chars, preview: t.head };
      }
      case 'pdf': {
        emit('working', 'خواندن PDF…');
        const r = await formats.pdfText(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'pdf', chars: r.chars, pages: r.pages, text: (r.text || '').slice(0, 4000) };
      }
      case 'epub': {
        emit('working', 'خواندن EPUB…');
        const r = await formats.epubText(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'epub', chapters: r.chapters, chars: r.chars, text: (r.text || '').slice(0, 4000) };
      }
      case 'djvu': {
        emit('working', 'خواندن DjVu…');
        const r = await formats.djvuText(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'djvu', chars: r.chars, text: (r.text || '').slice(0, 4000) };
      }
      case 'docx': {
        emit('working', 'خواندن Word…');
        const outHtml = path.join(o.outDir || os.tmpdir(), `${path.basename(filePath, path.extname(filePath))}.html`);
        const r = await formats.docxHtml(filePath, outHtml, { onProgress: onP, startedAt });
        if (r.ok) {
          let html = '';
          try { html = fs.readFileSync(r.out, 'utf8'); } catch { html = ''; }
          const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
          return { ok: true, ...base, kind: 'docx', htmlFile: r.out, chars: text.length, text: text.slice(0, 4000), verified: r.verified, tool: 'mammoth' };
        }
        if (!r.missing) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        const so = await sofficeToText(filePath);
        if (!so.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'docx', chars: so.chars, text: so.text.slice(0, 4000), tool: 'soffice', note: 'mammoth نبود؛ متن با LibreOffice خوانده شد.' };
      }
      case 'xlsx':
      case 'pptx': {
        emit('working', id.family === 'xlsx' ? 'خواندن اکسل…' : 'خواندن پاورپوینت…');
        const r = await parseOfficeZip(filePath, id.family);
        if (!r.ok) return { ok: false, ...base, error: r.error };
        return { ok: true, ...base, kind: id.family, chars: r.chars, text: r.text, parts: r.parts };
      }
      case 'xls': {
        emit('working', 'خواندن اکسل قدیمی…');
        const r = await formats.xlsRead(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        const totalRows = (r.sheets || []).reduce((n, s) => n + (s.rows || 0), 0);
        const preview = (r.sheets && r.sheets[0] && r.sheets[0].sample) || [];
        return { ok: true, ...base, kind: 'xls', sheets: r.sheets, rows: totalRows, preview };
      }
      case 'odf': {
        emit('working', 'خواندن سند ODF…');
        const r = await formats.odfText(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'odf', paragraphs: r.paragraphs, chars: r.chars, text: (r.text || '').slice(0, 4000) };
      }
      case 'office-legacy': {
        emit('working', 'خواندن سند قدیمی با LibreOffice…');
        const so = await sofficeToText(filePath);
        if (!so.ok) return { ok: false, ...base, error: so.error, missing: so.missing, tool: so.tool };
        return { ok: true, ...base, kind: 'office-legacy', chars: so.chars, text: so.text.slice(0, 4000), tool: 'soffice' };
      }
      case 'ebook-legacy': {
        return { ok: false, ...base, error: 'این قالب (MOBI/AZW3/CHM) بدون Calibre خوانده نمی‌شود؛ Calibre سنگین است و نصب نشده (جایگزین سبک ندارد).', gap: 'calibre-missing' };
      }
      default:
        break;
    }
  } catch (e) {
    return { ok: false, ...base, error: `خطا در خواندن فایل: ${e.message}` };
  }
  return parseFileRest(filePath, id, base, o, emit, startedAt);
}

async function parseFileRest(filePath, id, base, o, emit, startedAt) {
  const onP = o.onProgress;
  try {
    switch (id.family) {
      case 'archive': {
        emit('working', 'فهرست آرشیو…');
        const tools = [['7z', ['l', filePath]], ['unzip', ['-l', filePath]], ['tar', ['tzf', filePath]]];
        for (const [bin, args] of tools) {
          if (!(await formats.which(bin))) continue;
          const r = await run([bin, ...args], { timeoutMs: 120000 });
          if (!r.err || r.stdout) {
            const lines = r.stdout.trim().split('\n').filter(Boolean);
            return { ok: true, ...base, kind: 'archive', tool: bin, entries: lines.length, listing: lines.slice(0, 100).join('\n').slice(0, 4000) };
          }
        }
        return { ok: false, ...base, error: 'برای فهرست آرشیو ابزار 7z/unzip/tar پیدا نشد.', missing: true, tool: '7z' };
      }
      case 'image': {
        emit('working', 'خواندن عکس…');
        const r = await formats.ocrImage(filePath, { langs: 'fas+eng', onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'image', ocrChars: (r.text || '').length, ocrText: (r.text || '').slice(0, 4000) };
      }
      case 'audio': {
        emit('working', 'بررسی صدا…');
        const r = await run(['ffprobe', '-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath], { timeoutMs: 60000 });
        if (r.err) return { ok: false, ...base, error: 'ffprobe صدا را نخواند.', missing: true, tool: 'ffprobe' };
        let j = {};
        try { j = JSON.parse(r.stdout); } catch { j = {}; }
        const fmt = j.format || {};
        return { ok: true, ...base, kind: 'audio', duration: Number(fmt.duration || 0), format: fmt.format_name || '', bitRate: fmt.bit_rate || '', streams: (j.streams || []).map((s) => `${s.codec_type}:${s.codec_name}`) };
      }
      case 'video': {
        emit('working', 'بررسی ویدیو…');
        const r = await run(['ffprobe', '-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath], { timeoutMs: 60000 });
        if (r.err) return { ok: false, ...base, error: 'ffprobe ویدیو را نخواند.', missing: true, tool: 'ffprobe' };
        let j = {};
        try { j = JSON.parse(r.stdout); } catch { j = {}; }
        const fmt = j.format || {};
        const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
        const subs = (j.streams || []).filter((s) => s.codec_type === 'subtitle').length;
        return { ok: true, ...base, kind: 'video', duration: Number(fmt.duration || 0), format: fmt.format_name || '', width: v.width || 0, height: v.height || 0, codec: v.codec_name || '', subtitleTracks: subs };
      }
      case 'model': {
        emit('working', 'خواندن مدل سه‌بعدی…');
        const r = await formats.modelInfo(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'model', tool: r.tool, meshes: r.meshes, vertices: r.vertices, faces: r.faces, bounds: r.bounds };
      }
      case 'font': {
        emit('working', 'خواندن فونت…');
        const r = await formats.fontInfo(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'font', tool: r.tool, family: r.family, subfamily: r.subfamily, version: r.version, glyphs: r.glyphs, tables: r.tables };
      }
      case 'apk': {
        emit('working', 'خواندن APK…');
        const r = await formats.apkInfo(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'apk', tool: r.tool, package: r.package, version: r.version, versionCode: r.versionCode, minSdk: r.minSdk, targetSdk: r.targetSdk, permissionCount: r.permissionCount, permissions: (r.permissions || []).slice(0, 20), activities: (r.activities || []).slice(0, 10) };
      }
      case 'iso': {
        emit('working', 'فهرست ISO…');
        const r = await formats.isoList(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'iso', tool: r.tool, files: r.files, sample: r.sample };
      }
      case 'torrent': {
        emit('working', 'خواندن تورنت…');
        const r = await formats.torrentInfo(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'torrent', tool: r.tool, text: (r.text || '').slice(0, 4000) };
      }
      case 'sqlite': {
        emit('working', 'خواندن پایگاه داده…');
        const r = await formats.sqliteInfo(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'sqlite', tool: r.tool, tables: r.tables };
      }
      case 'midi': {
        emit('working', 'خواندن MIDI…');
        const r = await formats.midiInfo(filePath, { onProgress: onP, startedAt });
        if (!r.ok) return { ok: false, ...base, error: r.error, missing: r.missing, tool: r.tool };
        return { ok: true, ...base, kind: 'midi', tool: r.tool, type: r.type, tracks: r.tracks, lengthSec: r.lengthSec, ticksPerBeat: r.ticksPerBeat, detail: r.detail };
      }
      default: {
        return { ok: false, ...base, error: `قالب .${id.ext} را نمی‌شناسم؛ فایل را به‌صورت خام نگه می‌دارم ولی محتوایش را نمی‌توانم بخوانم.`, gap: 'unknown-format' };
      }
    }
  } catch (e) {
    return { ok: false, ...base, error: `خطا در خواندن فایل: ${e.message}` };
  }
}

module.exports = { identifyFile, parseFile, familyOf, extOf };
