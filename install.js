// install.js — v6 IN-CHAT TOOL INSTALL.
//
// When the user asks IN CHAT to install a tool ("yt-dlp رو نصب کن",
// "تلتون نصب کن"), the bot must do it for real: run the right
// installer in the box, verify the tool is actually present
// afterwards, and report the honest result. This module is that
// capability: a route table (tool name in Persian/English -> fixed
// installer argv + verify step) and installTool(), which runs
// install -> verify and never claims success it did not check.
//
// ROOT CAUSE it fixes (same as scripts/install-userbot.sh): the
// codespace egress proxy breaks pypi.org, so plain `pip install`
// fails in the box. Python packages therefore install from VENDORED
// wheels in vendor/ (--no-index, no network); apt packages install
// from the Debian archive (which the proxy does not break).
//
// SAFETY: every installer is a FIXED argv array from the route
// table. User text NEVER enters an argv — it only selects the route
// key (via parseInstallRequest). There is no shell, no string
// interpolation, no arbitrary command. Unknown names are refused
// with the installable list. Tools with no viable route (demucs:
// CPU torch ~190 MB from the broken index, nothing vendored) are
// reported as uninstallable with the exact reason — never faked.
'use strict';

const { execFile } = require('node:child_process');
const path = require('node:path');

const VENDOR_DIR = path.join(__dirname, 'vendor');
const INSTALL_TIMEOUT_MS = 300000;

// kind:
//   'pip-vendor'  — wheels from vendor/ (offline; the fixed route)
//   'pip'         — network pip (only where no wheel exists; fails honestly on the proxy)
//   'apt'         — sudo -n apt-get install -y <fixed package> (Debian archive)
//   'script'      — a fixed repo script (the userbot stack)
//   'unavailable' — no viable route; installTool returns ok:false with the reason.
const ROUTES = {
  telethon: {
    label: 'Telethon', kind: 'pip-vendor', spec: 'telethon==1.45.0',
    verify: { kind: 'py', module: 'telethon' },
    aliases: ['telethon', 'تلتون'],
  },
  pytgcalls: {
    label: 'py-tgcalls', kind: 'pip-vendor', spec: 'py-tgcalls==2.3.3',
    verify: { kind: 'py', module: 'pytgcalls' },
    aliases: ['pytgcalls', 'py-tgcalls', 'پی‌تی‌جی‌کالز', 'پی تی جی کالز', 'تی‌جی‌کالز'],
  },
  userbot: {
    label: 'ابزارهای یوزربات (Telethon + py-tgcalls)', kind: 'script',
    script: path.join(__dirname, 'scripts', 'install-userbot.sh'),
    verify: { kind: 'py', module: 'telethon' },
    aliases: ['userbot', 'یوزربات'],
  },
  'python-pptx': {
    label: 'python-pptx', kind: 'pip-vendor', spec: 'python-pptx==1.0.2',
    verify: { kind: 'py', module: 'pptx' },
    aliases: ['python-pptx', 'pptx', 'پاورپوینت'],
  },
  'yt-dlp': {
    label: 'yt-dlp', kind: 'apt', pkg: 'yt-dlp',
    verify: { kind: 'cli', bin: 'yt-dlp' },
    aliases: ['yt-dlp', 'ytdlp'],
  },
  ffmpeg: {
    label: 'ffmpeg', kind: 'apt', pkg: 'ffmpeg',
    verify: { kind: 'cli', bin: 'ffmpeg' },
    aliases: ['ffmpeg'],
  },
  'espeak-ng': {
    label: 'espeak-ng', kind: 'apt', pkg: 'espeak-ng',
    verify: { kind: 'cli', bin: 'espeak-ng' },
    aliases: ['espeak-ng', 'espeak'],
  },
  whois: {
    label: 'whois', kind: 'apt', pkg: 'whois',
    verify: { kind: 'cli', bin: 'whois' },
    aliases: ['whois'],
  },
  jq: {
    label: 'jq', kind: 'apt', pkg: 'jq',
    verify: { kind: 'cli', bin: 'jq' },
    aliases: ['jq'],
  },
  sox: {
    label: 'sox', kind: 'apt', pkg: 'sox',
    verify: { kind: 'cli', bin: 'sox' },
    aliases: ['sox'],
  },
  mediainfo: {
    label: 'mediainfo', kind: 'apt', pkg: 'mediainfo',
    verify: { kind: 'cli', bin: 'mediainfo' },
    aliases: ['mediainfo'],
  },
  gifsicle: {
    label: 'gifsicle', kind: 'apt', pkg: 'gifsicle',
    verify: { kind: 'cli', bin: 'gifsicle' },
    aliases: ['gifsicle'],
  },
  demucs: {
    label: 'Demucs', kind: 'unavailable',
    reason: 'Demucs به torch نسخه‌ی CPU (حدود ۱۹۰ مگابایت) نیاز دارد که فقط از ایندکس PyPI/PyTorch می‌آید و همان پروکسیِ خرابِ کداسپیس جلویش را می‌گیرد؛ در مخزن هم وندور نشده (کل استک حدود ۷۰۰ مگابایت می‌شود). پس فعلاً راه نصب مطمئنی برایش نیست.',
    aliases: ['demucs', 'دموکس'],
  },
};

// Compact a string for alias matching: drop case, ZWNJ/ZWJ, spaces,
// dashes and underscores, so 'پی‌تی‌جی‌کالز', 'py-tgcalls' and
// 'pytgcalls' all match the same route.
function compact(s) {
  return String(s || '').toLowerCase().replace(/[\u200C\u200D\s\-_]+/g, '');
}

// Longest alias first, so 'python-pptx' wins over 'pptx' and a
// two-word Persian alias wins over a shorter substring of it.
const ALIAS_INDEX = Object.entries(ROUTES)
  .flatMap(([key, r]) => (r.aliases || []).map((a) => ({ key, alias: a, len: compact(a).length })))
  .sort((a, b) => b.len - a.len);

function resolveToolKey(name) {
  const c = compact(name);
  if (!c) return null;
  if (ROUTES[c]) return c;
  const hit = ALIAS_INDEX.find((e) => c.includes(compact(e.alias)));
  return hit ? hit.key : null;
}

// Install verbs (imperative only). A bare statement like
// "تلتون نصب نیست" (Telethon is not installed) is NOT an install
// request — it falls through to the AI, which answers the status.
// "تلتون نصب کن" / "yt-dlp رو نصب کن" / "please install telethon" are.
const INSTALL_VERB_RE = /نصب\s*(ش|بکن|کن|کنید|کنین)|install\b/i;

function parseInstallRequest(text) {
  const t = String(text || '');
  if (!INSTALL_VERB_RE.test(t)) return null;
  return resolveToolKey(t);
}

function listInstallable() {
  return Object.entries(ROUTES)
    .filter(([, r]) => r.kind !== 'unavailable')
    .map(([, r]) => r.label);
}

// Default executor: execFile, no shell, 5 min cap. Returns
// { code, stdout, stderr, error }. PYTHONNOUSERSITE=0 so a
// `pip install --user` is visible to the verify import (see
// scripts/install-userbot.sh for why).
function defaultExec(cmd, args, timeoutMs = INSTALL_TIMEOUT_MS) {
  return new Promise((resolve) => {
    execFile(cmd, args, {
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env, PYTHONNOUSERSITE: '0' },
    }, (err, stdout, stderr) => {
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        stdout: stdout || '',
        stderr: stderr || '',
        error: err ? err.message : '',
      });
    });
  });
}

function verifyArgv(route) {
  if (route.verify.kind === 'py') return ['python3', ['-c', `import ${route.verify.module}`]];
  return ['sh', ['-c', `command -v ${route.verify.bin}`]];
}

function installArgv(route) {
  switch (route.kind) {
    case 'pip-vendor':
      return ['python3', ['-m', 'pip', 'install', '--user', '--break-system-packages', '--no-index', '--find-links', VENDOR_DIR, route.spec]];
    case 'pip':
      return ['python3', ['-m', 'pip', 'install', '--user', '--break-system-packages', route.spec]];
    case 'apt':
      return ['sudo', ['-n', 'apt-get', 'install', '-y', route.pkg]];
    case 'script':
      return ['bash', [route.script]];
    default:
      return null;
  }
}

// installTool(name, opts) — opts.exec is an injectable executor
// (cmd, args) => Promise<{code, stdout, stderr, error}> for tests.
// Returns { ok, tool, label, alreadyInstalled, installed, verified,
// detailFa, error? }. ok is true ONLY when the verify step passes
// afterwards (or passed before — already installed).
async function installTool(name, opts = {}) {
  const exec = opts.exec || defaultExec;
  const key = resolveToolKey(name);
  if (!key) {
    return {
      ok: false, tool: null, label: null, alreadyInstalled: false,
      installed: false, verified: false,
      detailFa: `«${String(name || '').slice(0, 80)}» را نمی‌شناسم. ابزارهایی که می‌توانم نصب کنم: ${listInstallable().join('، ')}.`,
    };
  }
  const route = ROUTES[key];
  if (route.kind === 'unavailable') {
    return {
      ok: false, tool: key, label: route.label, alreadyInstalled: false,
      installed: false, verified: false, detailFa: `«${route.label}» را نمی‌توانم نصب کنم: ${route.reason}`,
    };
  }
  const [vcmd, vargs] = verifyArgv(route);
  const already = (await exec(vcmd, vargs)).code === 0;
  if (already) {
    return {
      ok: true, tool: key, label: route.label, alreadyInstalled: true,
      installed: false, verified: true,
      detailFa: `«${route.label}» از قبل نصب است و بررسی کردم که کار می‌کند.`,
    };
  }
  // Install (fixed argv only — nothing from the user's text is in it).
  const [icmd, iargs] = installArgv(route);
  let install = await exec(icmd, iargs);
  // apt without sudo: if `sudo -n` itself was the failure (no sudo /
  // no passwordless sudo in this box), retry once as plain apt-get.
  if (route.kind === 'apt' && install.code !== 0
    && /sudo/i.test(`${install.stderr || ''} ${install.error || ''}`)) {
    install = await exec('apt-get', ['install', '-y', route.pkg]);
  }
  if (install.code !== 0) {
    const why = ((install.stderr || install.stdout || install.error || 'علت نامشخص').trim().split('\n').slice(-3).join(' ') || '').slice(0, 300);
    return {
      ok: false, tool: key, label: route.label, alreadyInstalled: false,
      installed: false, verified: false, error: why,
      detailFa: `«${route.label}» نصب نشد. خطای نصب: ${why}`,
    };
  }
  const verified = (await exec(vcmd, vargs)).code === 0;
  if (!verified) {
    return {
      ok: false, tool: key, label: route.label, alreadyInstalled: false,
      installed: true, verified: false,
      detailFa: `نصب «${route.label}» بدون خطا تمام شد ولی بررسی نهایی نشان می‌دهد هنوز کار نمی‌کند؛ پس نصب‌شده حسابش نمی‌کنم.`,
    };
  }
  return {
    ok: true, tool: key, label: route.label, alreadyInstalled: false,
    installed: true, verified: true,
    detailFa: `«${route.label}» نصب شد و بررسی کردم که کار می‌کند.`,
  };
}

function installResultText(r) {
  if (!r) return 'نصب انجام نشد.';
  return r.detailFa;
}

module.exports = {
  ROUTES, VENDOR_DIR, compact, resolveToolKey, parseInstallRequest,
  listInstallable, installTool, installResultText,
};
