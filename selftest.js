// selftest.js — Mini-Hermes v6.4 JUDGMENT item 10: self-diagnostics
// + live disk guard.
//
// The Altare lesson: the original Hermes died because its 40 GB disk
// filled silently and nobody noticed until the box stopped. This
// module is the runtime side of that guard, for the 32 GB codespace:
//
//   runSelfTest()  — /selftest: runs the key checks and reports
//     pass/fail honestly. No check is ever faked: a missing tool, a
//     missing key or a dead lane is reported as failed, with the exact
//     reason and the fix.
//   checkDiskGuard() — the disk floor: warn below 10 GB free,
//     critical below the 8 GB floor. Pure function of the real disk.
//   startDiskGuard(intervalMs, onWarn) — the LIVE monitor: ticks on
//     an interval and calls onWarn(status) only when the level gets
//     WORSE (ok -> warn -> critical), so it warns once per worsening,
//     never spams. The timer is unref'd: it never keeps the process
//     alive on its own. server.js wires it at boot (see the note in
//     the module header of the report — this file alone does not
//     start it).
//
// No secrets are ever returned: keys are reported as present/absent
// booleans only, never their values.
// 'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const FLOOR_GB = 8; // never go below this free (user rule, disk budget)
const WARN_GB = 10; // warn when free space drops toward the floor

function gb(bytes) {
  return +(bytes / 1073741824).toFixed(2);
}

function diskInfo() {
  try {
    const s = fs.statfsSync('/');
    return { ok: true, totalGB: gb(s.bsize * s.blocks), freeGB: gb(s.bsize * s.bfree), usedGB: gb(s.bsize * (s.blocks - s.bfree)) };
  } catch (e) {
    return { ok: false, error: `دیسک خوانده نشد: ${e.message}` };
  }
}

function diskLevel(freeGB) {
  if (freeGB < FLOOR_GB) return 'critical';
  if (freeGB < WARN_GB) return 'warn';
  return 'ok';
}

function checkDiskGuard() {
  const d = diskInfo();
  if (!d.ok) return { ok: false, level: 'unknown', error: d.error };
  const level = diskLevel(d.freeGB);
  const message = level === 'critical'
    ? `دیسک بحرانی است: فقط ${d.freeGB} GB آزاد مانده — کف ${FLOOR_GB} GB رد شده. همین حالا فایل‌های اضافی را پاک کن یا کش را خالی کن.`
    : level === 'warn'
      ? `دیسک دارد پر می‌شود: ${d.freeGB} GB آزاد مانده — دارد به کف ${FLOOR_GB} GB نزدیک می‌شود.`
      : `دیسک خوب است: ${d.freeGB} GB آزاد از ${d.totalGB} GB.`;
  return { ok: true, kind: 'disk-guard', level, freeGB: d.freeGB, totalGB: d.totalGB, usedGB: d.usedGB, floorGB: FLOOR_GB, warnGB: WARN_GB, message };
}

function which(bin) {
  return new Promise((resolve) => {
    execFile('which', [bin], { timeout: 10000 }, (err, stdout) => {
      resolve(!err && String(stdout || '').trim() ? String(stdout).trim() : null);
    });
  });
}

function runCmd(bin, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs || 30000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

async function runSelfTest(opts) {
  const o = opts || {};
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: detail || '' });

  // 1. Runtime basics.
  add('node', true, `${process.version} روی ${os.platform()} ${os.arch()}`);
  add('uptime', true, `${Math.floor(os.uptime())} ثانیه بالا بوده؛ رم آزاد ${(os.freemem() / 1073741824).toFixed(1)} GB از ${(os.totalmem() / 1073741824).toFixed(1)} GB`);

  // 2. Disk floor — the Altare lesson.
  const d = diskInfo();
  if (d.ok) {
    add('disk', d.freeGB >= FLOOR_GB, `${d.freeGB} GB آزاد از ${d.totalGB} GB (کف ${FLOOR_GB} GB، هشدار زیر ${WARN_GB} GB)`);
  } else {
    add('disk', false, d.error);
  }

  // 3. AI keys — presence only, never values.
  const gemini = !!process.env.GEMINI_API_KEY;
  const gemini2 = !!process.env.GEMINI_API_KEY_2;
  add('gemini-key', gemini || gemini2, gemini && gemini2 ? 'دو کلید Gemini هست' : gemini ? 'کلید اول Gemini هست، دومی نیست' : gemini2 ? 'فقط کلید دوم Gemini هست' : 'هیچ کلید Gemini در محیط نیست — جواب هوش مصنوعی ممکن نیست');

  // 4. Core media tools (setup-media-tools.sh).
  const coreTools = ['ffmpeg', 'ffprobe', 'convert', 'yt-dlp', 'jq'];
  for (const t of coreTools) {
    const p = await which(t);
    add(`tool:${t}`, !!p, p || 'نصب نیست — bash .devcontainer/setup-media-tools.sh');
  }

  // 5. Judgment tools (install-extra-tools.sh + per-format sweep).
  const extraTools = ['tesseract', 'qrencode', 'zbarimg', 'qpdf', 'pandoc', 'ocrmypdf', 'mkvmerge'];
  for (const t of extraTools) {
    const p = await which(t);
    add(`tool:${t}`, !!p, p || 'نصب نیست — bash scripts/install-extra-tools.sh');
  }

  // 6. Python libraries the handlers need.
  const pyLibs = ['faster_whisper', 'pypdf', 'PIL', 'pandas'];
  for (const lib of pyLibs) {
    const r = await runCmd('python3', ['-c', `import ${lib}`], 30000);
    add(`py:${lib}`, !r.err, r.err ? 'نصب نیست' : 'نصب است');
  }

  // 7. Tesseract Persian — OCR is useless without the fas data.
  const tess = await which('tesseract');
  if (tess) {
    const r = await runCmd('tesseract', ['--list-langs'], 15000);
    const langs = (r.stdout || '').split('\n').map((s) => s.trim()).filter(Boolean);
    add('tesseract-fas', langs.includes('fas'), langs.length ? `زبان‌ها: ${langs.join(', ')}` : 'لیست زبان‌ها خوانده نشد');
  } else {
    add('tesseract-fas', false, 'tesseract نصب نیست');
  }

  // 8. Headless browser (screenshots).
  let playwright = false;
  try {
    require.resolve('playwright');
    playwright = true;
  } catch { /* not installed */ }
  add('playwright', playwright, playwright ? 'نصب است' : 'نصب نیست — اسکرین‌شات صفحه ممکن نیست');

  // 9. State files (capped memory, schedules).
  const memFile = path.join(process.cwd(), 'memory.local.json');
  try {
    const st = fs.statSync(memFile);
    add('memory-file', st.size <= 256 * 1024, `${(st.size / 1024).toFixed(1)} KB (سقف ۲۵۶ KB)`);
  } catch {
    add('memory-file', true, 'هنوز ساخته نشده — طبیعی است');
  }

  const passed = checks.filter((c) => c.ok).length;
  const failed = checks.filter((c) => !c.ok);
  const disk = checkDiskGuard();
  return {
    ok: failed.length === 0,
    kind: 'selftest',
    passed,
    failedCount: failed.length,
    total: checks.length,
    checks,
    failures: failed.map((c) => `${c.name}: ${c.detail}`),
    disk,
    verdict: failed.length === 0
      ? 'همه‌ی چک‌ها گذشت.'
      : `${failed.length} چک از ${checks.length} تا نگذشت — ${failed.map((c) => c.name).join('، ')}`,
  };
}

// Live disk monitor. Calls onWarn(status) only when the level gets
// worse (ok -> warn -> critical); a recovery back to ok is also
// reported once. Returns { ok, stop } — call stop() to end it.
function startDiskGuard(intervalMs, onWarn) {
  const ms = Math.max(60000, Number(intervalMs) || 3600000);
  let lastLevel = checkDiskGuard().level;
  const timer = setInterval(() => {
    const status = checkDiskGuard();
    if (!status.ok) return;
    if (status.level !== lastLevel) {
      const worsened = (lastLevel === 'ok' && status.level !== 'ok')
        || (lastLevel === 'warn' && status.level === 'critical');
      lastLevel = status.level;
      if (typeof onWarn === 'function' && (worsened || status.level === 'ok')) {
        try {
          onWarn(status);
        } catch { /* the monitor must never crash the bot */ }
      }
    }
  }, ms);
  if (typeof timer.unref === 'function') timer.unref();
  return { ok: true, intervalMs: ms, level: lastLevel, stop: () => clearInterval(timer) };
}

module.exports = { runSelfTest, checkDiskGuard, startDiskGuard, diskInfo, diskLevel, FLOOR_GB, WARN_GB };
