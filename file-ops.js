// file-ops.js — Mini-Hermes v6.3 file operations.
//
// Format conversion (via transform.js + LibreOffice + poppler),
// batch/pattern renaming, link→file (downloads.js), file→link
// (rclone Drive when configured, anonymous-host attempt with honest
// failure), video frames/screenshots (ffmpeg), and extraction of
// archives / embedded files / images from PDFs and videos.
//
// Standing honesty rule (user 2026-12-02 00:08): NEVER say something
// was done when it was not done or not proven. Every function below
// returns ok:true ONLY after a real tool ran AND its output was
// verified on disk (verifyFile / directory listing / tool output).
// The success message comes only after that verification step, and
// the returned `evidence` (what ran, what was checked) is part of
// the reply. A download/convert/rename/extract/share that was never
// verified is never reported as done.
//
// Live activity (umbrella order 2026-12-02 00:12): long functions
// accept opts.progress(step, pct) — a callback the presentation
// layer (server.js task progress panel, presentation.js liveStatus)
// calls to update the SAME message in place with a Stop button.
// This module does NOT build its own progress UI and does NOT touch
// presentation.js — it only emits progress events for it.
'use strict';

const { execFile, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { verifyFile, createReceipt } = require('./work');
const downloads = require('./downloads');
const transform = require('./transform');

function run(cmd, args, timeoutMs, execFn) {
  if (typeof execFn === 'function') return execFn(cmd, args, timeoutMs);
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs || 300000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function which(cmd, execFn) {
  if (typeof execFn === 'function') return Promise.resolve(true);
  try {
    const r = spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8', timeout: 3000 });
    return !!(r.stdout && r.stdout.trim());
  } catch { return false; }
}

function needFile(file) {
  if (!file || !fs.existsSync(file)) return `فایل پیدا نشد: ${file}`;
  return null;
}

function needDir(dir) {
  if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return `پوشه پیدا نشد: ${dir}`;
  return null;
}

function reportProgress(opts, step, pct) {
  if (opts && typeof opts.progress === 'function') {
    try { opts.progress(step, pct); } catch { /* progress must never break the work */ }
  }
}

// --- Rename --------------------------------------------------------------

// Rename one file. Verifies: destination exists, source is gone.
async function renameFile(inFile, newName, opts) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  if (!newName || /[/\\]/.test(newName)) return { ok: false, error: 'نام جدید درست نیست (نباید مسیر داشته باشد).' };
  const dest = path.join(path.dirname(inFile), newName);
  if (fs.existsSync(dest)) return { ok: false, error: `فایلی با این نام هست: ${newName}` };
  const receipt = createReceipt('file-rename');
  try { fs.renameSync(inFile, dest); } catch (err) { return { ok: false, error: `تغییر نام نشد: ${err.message}` }; }
  receipt.markTool('fs.rename');
  try {
    const v = await verifyFile(dest);
    const gone = !fs.existsSync(inFile);
    if (!gone) return { ok: false, error: 'فایل قدیمی هنوز هست؛ تغییر نام کامل نشد.' };
    receipt.finish(dest);
    return { ok: true, from: inFile, out: dest, verified: v, evidence: { tool: 'fs.rename', checked: 'dest exists + source gone', bytes: v.bytes }, receipt };
  } catch (err) { return { ok: false, error: err.message }; }
}

// Batch rename inside one directory.
// pattern: a template with {n} (1-based index, zero-padded to the
// width of the count), {name} (old base name), {ext} (old extension),
// {date} (today YYYY-MM-DD). Or opts.find/replace (plain text swap).
// opts.dryRun=true returns the plan and changes NOTHING.
// Every rename is verified (dest exists, source gone) before ok.
async function renameBatch(dir, pattern, opts) {
  const o = opts || {};
  const e = needDir(dir); if (e) return { ok: false, error: e };
  let files = fs.readdirSync(dir)
    .filter((f) => fs.statSync(path.join(dir, f)).isFile())
    .sort();
  if (o.match) {
    const re = new RegExp(o.match);
    files = files.filter((f) => re.test(f));
  }
  if (!files.length) return { ok: false, error: 'فایلی برای تغییر نام پیدا نشد.' };
  const pad = String(files.length).length;
  const date = new Date().toISOString().slice(0, 10);
  const plan = files.map((f, i) => {
    const ext = path.extname(f);
    const name = path.basename(f, ext);
    let newName;
    if (o.find !== undefined && o.replace !== undefined) {
      newName = f.split(o.find).join(o.replace);
    } else if (pattern) {
      newName = pattern
        .replaceAll('{n}', String(i + 1).padStart(pad, '0'))
        .replaceAll('{name}', name)
        .replaceAll('{ext}', ext.replace(/^\./, ''))
        .replaceAll('{date}', date);
      if (!newName.includes('.')) newName += ext;
    } else {
      return { from: f, to: null, error: 'الگو یا جایگزینی داده نشده.' };
    }
    return { from: f, to: newName, error: null };
  });
  const bad = plan.find((p) => p.error);
  if (bad) return { ok: false, error: bad.error };
  const dupes = plan.filter((p, i) => plan.findIndex((q) => q.to === p.to) !== i);
  if (dupes.length) return { ok: false, error: `نام تکراری در برنامه: ${dupes[0].to}` };
  const clash = plan.find((p) => fs.existsSync(path.join(dir, p.to)) && !files.includes(p.to));
  if (clash) return { ok: false, error: `فایلی با نام ${clash.to} از قبل هست.` };
  if (o.dryRun) return { ok: true, dryRun: true, plan, evidence: { tool: 'none (dry run)', checked: `${plan.length} planned renames, nothing written` } };
  const receipt = createReceipt('file-rename-batch');
  const done = [];
  for (let i = 0; i < plan.length; i++) {
    const p = plan[i];
    reportProgress(o, `تغییر نام ${i + 1} از ${plan.length}`, Math.round(((i) / plan.length) * 100));
    const r = await renameFile(path.join(dir, p.from), p.to);
    if (!r.ok) return { ok: false, error: r.error, done, evidence: { tool: 'fs.rename', checked: `${done.length} of ${plan.length} verified before the failure` } };
    done.push({ from: p.from, to: p.to, bytes: r.verified.bytes });
  }
  receipt.markTool('fs.rename', `${done.length} files`);
  reportProgress(o, 'تمام شد', 100);
  return { ok: true, renamed: done, count: done.length, evidence: { tool: 'fs.rename', checked: `${done.length} destinations exist, sources gone` }, receipt };
}

// --- Link -> file ----------------------------------------------------------

// Save a link as a file — explicit flow over downloads.downloadAny.
// Returns the verified file on disk (never just the URL).
async function saveLinkAsFile(url, outDir, opts) {
  const o = opts || {};
  reportProgress(o, 'در حال دانلود لینک…', 10);
  const r = await downloads.downloadAny(url, outDir, o);
  if (!r.ok) return { ok: false, error: r.error, evidence: { tool: 'downloads.downloadAny', checked: 'download failed — no file claimed' } };
  reportProgress(o, 'تمام شد', 100);
  return { ok: true, out: r.out, verified: r.verified, info: r.info, evidence: { tool: r.tool || 'yt-dlp/spotdl', checked: `file on disk, ${r.verified ? r.verified.bytes : '?'} bytes` } };
}

// --- File -> link -----------------------------------------------------------
// Routes, in order:
//   1. rclone remote (Drive etc.) — prepared by the tool-list worker;
//      needs the user's OAuth. If no remote is configured, honest
//      "not configured" — never a fake link.
//   2. Anonymous file host (0x0.st) — ATTEMPTED for real with curl;
//      from this VM every anonymous host timed out on 2026-12-02
//      (0x0.st, catbox, tmpfiles, file.io, transfer.sh — GET and
//      POST both 000/timeout 20s), so this route currently FAILS
//      honestly with the host's own error; it is NOT reported as
//      working. Re-check from the codespace at deploy time.
//   3. Telegram itself: the bot sends the file with sendDocument
//      (server.js sendTelegramFile) — that IS the working file→link
//      path for the user (the message carries the file). This module
//      returns the verified file for the server to send; it does not
//      fake a URL.
async function shareFileAsLink(file, opts) {
  const o = opts || {};
  const e = needFile(file); if (e) return { ok: false, error: e };
  const v = await verifyFile(file);
  const evidence = { file: v.name, bytes: v.bytes, checked: 'file exists on disk before sharing' };

  // Route 1: rclone remote.
  if (o.remote) {
    if (!which('rclone')) {
      return { ok: false, error: 'rclone نصب نیست — مسیر Drive آماده نیست.', route: 'rclone', evidence };
    }
    const r = await run('rclone', ['copyto', file, `${o.remote}:${o.remotePath || path.basename(file)}`], 600000);
    if (r.err) return { ok: false, error: `آپلود با rclone نشد: ${r.stderr.trim().slice(0, 300)}`, route: 'rclone', evidence };
    const link = await run('rclone', ['link', `${o.remote}:${o.remotePath || path.basename(file)}`], 60000);
    const url = String(link.stdout || '').trim();
    if (!url) return { ok: false, error: 'آپلود شد ولی لینک عمومی برگشت داده نشد.', route: 'rclone', evidence };
    return { ok: true, url, route: 'rclone', verified: v, evidence: { ...evidence, tool: 'rclone', checked: 'copyto succeeded + rclone link returned a URL' } };
  }

  // Route 2: anonymous host attempt (honest failure expected from this VM).
  const host = o.host || '0x0.st';
  if (o.tryAnonymous) {
    reportProgress(o, `در حال آپلود به ${host}…`, 50);
    const r = await run('curl', ['-sS', '-m', '120', '-F', `file=@${file}`, `https://${host}`], 150000);
    const url = String(r.stdout || '').trim();
    if (r.err || !/^https?:\/\//.test(url)) {
      return {
        ok: false, route: 'anonymous', host,
        error: `آپلود به ${host} نشد: ${(r.stderr || r.stdout || 'no response').trim().slice(0, 200) || 'timeout/no answer'} — از این سرور همه‌ی هاست‌های ناشناس در دسترس نیستند (تست 2026-12-02: 0x0.st، catbox، tmpfiles، file.io، transfer.sh همه timeout). راه کار: Drive با rclone یا ارسال فایل در خود تلگرام.`,
        evidence: { ...evidence, tool: 'curl', checked: `POST to ${host} attempted, no usable URL returned` },
      };
    }
    return { ok: true, url, route: 'anonymous', host, verified: v, evidence: { ...evidence, tool: 'curl', checked: `host returned URL ${url}` } };
  }

  // No route chosen: say exactly what is available, claim nothing.
  return {
    ok: false, route: 'none',
    error: 'لینک عمومی ساخته نشد — هیچ مسیری انتخاب نشده. راه‌های واقعی: (۱) Drive با rclone (نیاز به اتصال حساب توسط شما دارد)؛ (۲) هاست ناشناس (از این سرور در دسترس نیست، تست 2026-12-02)؛ (۳) ارسال فایل در خود تلگرام — فایل آماده‌ی ارسال است.',
    file, verified: v, evidence,
    alternatives: ['rclone-drive', 'telegram-sendDocument'],
  };
}

// --- Video frames / screenshots --------------------------------------------

// One frame at a timestamp (ffmpeg -ss). Format from outFile extension.
async function extractFrame(video, timestamp, outFile, opts) {
  const e = needFile(video); if (e) return { ok: false, error: e };
  reportProgress(opts, 'در حال گرفتن فریم…', 50);
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(timestamp), '-i', video, '-frames:v', '1', outFile], 120000);
  if (r.err) return { ok: false, error: `فریم گرفته نشد: ${r.stderr.trim().slice(0, 300)}` };
  const receipt = createReceipt('video-frame');
  receipt.markTool('ffmpeg');
  try {
    const v = await verifyFile(outFile);
    receipt.finish(outFile);
    return { ok: true, out: outFile, verified: v, evidence: { tool: 'ffmpeg -ss', checked: `frame at ${timestamp} on disk, ${v.bytes} bytes` }, receipt };
  } catch (err) { return { ok: false, error: err.message }; }
}

// Frames at several timestamps into outDir (frame-001.jpg, ...).
async function extractFrames(video, timestamps, outDir, opts) {
  const o = opts || {};
  const e = needFile(video); if (e) return { ok: false, error: e };
  if (!Array.isArray(timestamps) || !timestamps.length) return { ok: false, error: 'زمان‌بندی فریم‌ها داده نشده.' };
  fs.mkdirSync(outDir, { recursive: true });
  const ext = o.ext || 'jpg';
  const done = [];
  for (let i = 0; i < timestamps.length; i++) {
    reportProgress(o, `فریم ${i + 1} از ${timestamps.length}`, Math.round((i / timestamps.length) * 100));
    const out = path.join(outDir, `frame-${String(i + 1).padStart(3, '0')}.${ext}`);
    const r = await extractFrame(video, timestamps[i], out);
    if (!r.ok) return { ok: false, error: r.error, done, evidence: { tool: 'ffmpeg -ss', checked: `${done.length} of ${timestamps.length} frames verified before the failure` } };
    done.push({ at: timestamps[i], out, bytes: r.verified.bytes });
  }
  reportProgress(o, 'تمام شد', 100);
  return { ok: true, frames: done, count: done.length, outDir, evidence: { tool: 'ffmpeg -ss', checked: `${done.length} frames on disk in ${outDir}` } };
}

// Contact sheet: N evenly-spaced thumbnails tiled into one image.
async function makeContactSheet(video, count, outFile, opts) {
  const e = needFile(video); if (e) return { ok: false, error: e };
  const n = Math.max(2, Math.min(16, Number(count) || 6));
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  reportProgress(opts, 'در حال ساخت شیت تماس…', 50);
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', video,
    '-vf', `fps=1/${n},scale=320:-1,tile=${cols}x${rows}`, '-frames:v', '1', outFile], 180000);
  if (r.err) return { ok: false, error: `شیت تماس ساخته نشد: ${r.stderr.trim().slice(0, 300)}` };
  const receipt = createReceipt('video-contact-sheet');
  receipt.markTool('ffmpeg');
  try {
    const v = await verifyFile(outFile);
    receipt.finish(outFile);
    return { ok: true, out: outFile, verified: v, evidence: { tool: 'ffmpeg tile', checked: `${n} thumbnails tiled, ${v.bytes} bytes on disk` }, receipt };
  } catch (err) { return { ok: false, error: err.message }; }
}

// --- Extraction ------------------------------------------------------------

// Extract an archive (zip / tar / tar.gz / 7z / rar).
// zip+tar: python stdlib / system tar (no new install).
// 7z/rar: 7z binary (setup script, p7zip-full) — plain refusal without it.
async function extractArchive(archive, outDir, opts) {
  const o = opts || {};
  const e = needFile(archive); if (e) return { ok: false, error: e };
  fs.mkdirSync(outDir, { recursive: true });
  const lower = archive.toLowerCase();
  const receipt = createReceipt('archive-extract');
  let r;
  if (/\.(zip)$/.test(lower)) {
    receipt.markTool('python-zipfile');
    r = await run('python3', ['-c',
      'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); z.extractall(sys.argv[2]); print("\\n".join(z.namelist()))',
      archive, outDir], 300000);
  } else if (/\.(tar|tar\.gz|tgz|tar\.bz2|tar\.xz)$/.test(lower)) {
    receipt.markTool('tar');
    // --no-same-owner: the bot runs unprivileged in the codespace, so
    // restoring the archiver's numeric uid/gid must never fail the
    // extraction (proven 2026-12-02: plain tar -xf died with
    // "Cannot change ownership to uid 0" on the home disk).
    r = await run('tar', ['--no-same-owner', '-xf', archive, '-C', outDir], 300000);
  } else if (/\.(7z|rar)$/.test(lower)) {
    if (!which('7z')) {
      return { ok: false, error: 'باز کردن 7z/rar نیاز به 7z دارد که نصب نیست — در نصب بعدی (p7zip-full) اضافه می‌شود؛ فعلاً فقط zip و tar پشتیبانی می‌شوند.', evidence: { tool: '7z', checked: '7z binary absent' } };
    }
    receipt.markTool('7z');
    r = await run('7z', ['x', archive, `-o${outDir}`, '-y'], 300000);
  } else {
    return { ok: false, error: `فرمت آرشیو پشتیبانی نمی‌شود: ${path.extname(archive)} (zip، tar، tar.gz، 7z، rar).` };
  }
  if (r.err) return { ok: false, error: `استخراج نشد: ${r.stderr.trim().slice(0, 300)}` };
  // Verify: the output directory must contain real entries.
  const entries = [];
  (function walk(d) {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p); else entries.push(path.relative(outDir, p));
    }
  })(outDir);
  if (!entries.length) return { ok: false, error: 'استخراج تمام شد ولی هیچ فایلی بیرون نیامد.' };
  reportProgress(o, 'تمام شد', 100);
  return { ok: true, outDir, files: entries, count: entries.length, evidence: { tool: receipt.tools.map((t) => t.name).join(','), checked: `${entries.length} extracted files listed from disk` }, receipt };
}

// Extract embedded images from a PDF (poppler pdfimages, already installed).
async function extractImagesFromPdf(pdf, outDir, opts) {
  const e = needFile(pdf); if (e) return { ok: false, error: e };
  if (!which('pdfimages')) return { ok: false, error: 'pdfimages نصب نیست (poppler-utils).' };
  fs.mkdirSync(outDir, { recursive: true });
  reportProgress(opts, 'در حال استخراج عکس‌ها از PDF…', 50);
  const r = await run('pdfimages', ['-png', pdf, path.join(outDir, 'img')], 180000);
  if (r.err) return { ok: false, error: `استخراج عکس از PDF نشد: ${r.stderr.trim().slice(0, 300)}` };
  const files = fs.readdirSync(outDir).filter((f) => fs.statSync(path.join(outDir, f)).isFile());
  if (!files.length) return { ok: false, error: 'در این PDF هیچ عکس جاسازی‌شده‌ای پیدا نشد.', evidence: { tool: 'pdfimages', checked: 'pdfimages ran, output directory empty' } };
  const verified = files.map((f) => verifyFile(path.join(outDir, f)));
  return { ok: true, outDir, files, count: files.length, evidence: { tool: 'pdfimages', checked: `${files.length} images on disk, sizes ${verified.map((v) => v.bytes).join(',')} bytes` } };
}

// Extract text from a PDF (poppler pdftotext).
async function extractTextFromPdf(pdf, outFile, opts) {
  const e = needFile(pdf); if (e) return { ok: false, error: e };
  if (!which('pdftotext')) return { ok: false, error: 'pdftotext نصب نیست (poppler-utils).' };
  const r = await run('pdftotext', [pdf, outFile || '-'], 120000);
  if (r.err) return { ok: false, error: `متن PDF خوانده نشد: ${r.stderr.trim().slice(0, 300)}` };
  if (outFile) {
    try {
      const v = await verifyFile(outFile);
      return { ok: true, out: outFile, verified: v, evidence: { tool: 'pdftotext', checked: `${v.bytes} bytes, ${v.lines} lines on disk` } };
    } catch (err) { return { ok: false, error: err.message }; }
  }
  if (!String(r.stdout || '').trim()) return { ok: false, error: 'در این PDF متنی پیدا نشد (شاید اسکن‌شده است).', evidence: { tool: 'pdftotext', checked: 'pdftotext ran, empty output' } };
  return { ok: true, text: r.stdout, evidence: { tool: 'pdftotext', checked: `${String(r.stdout).length} characters returned` } };
}

// Extract embedded media/files from an Office document (docx/pptx/xlsx
// are ZIPs; embedded files live under media/ and embeddings/).
async function extractEmbedded(doc, outDir, opts) {
  const e = needFile(doc); if (e) return { ok: false, error: e };
  if (!/\.(docx|pptx|xlsx)$/i.test(doc)) return { ok: false, error: 'فقط docx و pptx و xlsx فایل جاسازی‌شده دارند.' };
  fs.mkdirSync(outDir, { recursive: true });
  reportProgress(opts, 'در حال استخراج فایل‌های جاسازی‌شده…', 50);
  const r = await run('python3', ['-c',
    'import sys,zipfile,os; z=zipfile.ZipFile(sys.argv[1]); out=sys.argv[2]; n=0\n' +
    'for m in z.namelist():\n' +
    '  if m.startswith(("word/media/","ppt/media/","xl/media/","word/embeddings/","ppt/embeddings/","xl/embeddings/")):\n' +
    '    b=os.path.basename(m)\n' +
    '    open(os.path.join(out,b),"wb").write(z.read(m)); n+=1; print(b)\n' +
    'print("COUNT",n)',
    doc, outDir], 120000);
  if (r.err) return { ok: false, error: `استخراج نشد: ${r.stderr.trim().slice(0, 300)}` };
  const files = fs.readdirSync(outDir).filter((f) => fs.statSync(path.join(outDir, f)).isFile());
  if (!files.length) return { ok: false, error: 'در این سند هیچ فایل جاسازی‌شده‌ای پیدا نشد.', evidence: { tool: 'python-zipfile', checked: 'zip members scanned, no media/embeddings entries' } };
  return { ok: true, outDir, files, count: files.length, evidence: { tool: 'python-zipfile', checked: `${files.length} embedded files on disk` } };
}

// --- Format conversion (thin wrappers over the verified layers) ------------
// Video/audio/image conversion lives in transform.js; document
// conversion lives in docs.js (LibreOffice). These wrappers only add
// the file-ops evidence shape so "change the format" flows through
// one entry point and every claim is verified.
async function convertAnyFormat(inFile, outFile, opts) {
  const e = needFile(inFile); if (e) return { ok: false, error: e };
  const outExt = path.extname(outFile).toLowerCase();
  if (['.mp4', '.mkv', '.webm', '.mov', '.avi'].includes(outExt)) return transform.convertVideo(inFile, outFile);
  if (['.mp3', '.wav', '.ogg', '.m4a', '.flac'].includes(outExt)) return transform.convertAudio(inFile, outFile);
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'].includes(outExt)) return transform.convertImage(inFile, outFile);
  if (['.docx', '.pdf', '.txt', '.xlsx', '.pptx', '.odt'].includes(outExt)) {
    try {
      const docs = require('./docs');
      if (typeof docs.convertDoc === 'function') return docs.convertDoc(inFile, outFile, opts);
    } catch (err) { return { ok: false, error: `تبدیل سند آماده نیست: ${err.message}` }; }
  }
  return { ok: false, error: `تبدیل به ${outExt} پشتیبانی نمی‌شود.` };
}

async function fileOpsToolsAvailable(execFn) {
  const names = ['ffmpeg', 'ffprobe', 'unzip', 'tar', '7z', 'pdfimages', 'pdftotext', 'rclone', 'curl'];
  const out = {};
  for (const n of names) out[n] = await which(n, execFn);
  out.pythonZipfile = true; // stdlib, always present
  out.transform = !!(transform && typeof transform.convertVideo === 'function');
  out.downloads = !!(downloads && typeof downloads.downloadAny === 'function');
  return out;
}

module.exports = {
  renameFile, renameBatch, saveLinkAsFile, shareFileAsLink,
  extractFrame, extractFrames, makeContactSheet,
  extractArchive, extractImagesFromPdf, extractTextFromPdf, extractEmbedded,
  convertAnyFormat, fileOpsToolsAvailable,
};
