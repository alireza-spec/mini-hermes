// apitap.js — Mini-Hermes v3 ApiTap runner (skill 131).
// ApiTap turns any website into an API without a browser: it reads
// pages, discovers endpoints, saves portable skill files, and replays
// them with plain fetch. The tool is the ApiTap CLI
// (@apitap/core, global npm install — Playwright is a hard dependency
// of it). The install is wired into setup-media-tools.sh; if the CLI
// is not present, every function here refuses plainly instead of
// faking an ApiTap run. This module is the thin runner, not a
// re-implementation: browse.js covers plain page-reading, ApiTap
// covers replayable skill generation.
'use strict';

const { execFile, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function which(cmd) {
  try {
    const r = spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8', timeout: 3000 });
    return !!(r.stdout && r.stdout.trim());
  } catch { return false; }
}

function apitapAvailable() {
  return which('apitap');
}

function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs || 120000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

// Discover a site's endpoints and save a portable skill file.
// Returns the skill file path on disk (verified) or a plain refusal.
async function discover(url, outDir) {
  if (!url || !/^https?:\/\//.test(url)) return { ok: false, error: 'آدرس درست نیست.' };
  if (!apitapAvailable()) {
    return { ok: false, error: 'ApiTap نصب نیست (npm install -g @apitap/core). با setup-media-tools.sh نصبش کن.' };
  }
  fs.mkdirSync(outDir, { recursive: true });
  const r = await run('apitap', ['discover', url, '--out', outDir], 180000);
  if (r.err) return { ok: false, error: `ApiTap اجرا نشد: ${(r.stderr || r.stdout || '').trim().slice(-300)}` };
  const files = fs.readdirSync(outDir).filter((f) => f.endsWith('.md') || f.endsWith('.json'));
  if (!files.length) return { ok: false, error: 'ApiTap فایل مهارت نساخت.' };
  return { ok: true, outDir, skills: files, stdout: r.stdout.slice(0, 500) };
}

// Replay a saved ApiTap skill with plain fetch (no browser).
async function replay(skillPath, params) {
  if (!fs.existsSync(skillPath)) return { ok: false, error: `فایل مهارت پیدا نشد: ${skillPath}` };
  if (!apitapAvailable()) {
    return { ok: false, error: 'ApiTap نصب نیست (npm install -g @apitap/core). با setup-media-tools.sh نصبش کن.' };
  }
  const args = ['run', skillPath];
  if (params) args.push('--params', JSON.stringify(params));
  const r = await run('apitap', args, 120000);
  if (r.err) return { ok: false, error: `ApiTap اجرا نشد: ${(r.stderr || r.stdout || '').trim().slice(-300)}` };
  return { ok: true, output: r.stdout.slice(0, 4000) };
}

module.exports = { apitapAvailable, discover, replay };
