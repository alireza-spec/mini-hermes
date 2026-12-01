// backup.js — Mini-Hermes v5 directory backup + security guard.
//
// createBackup: real tar (execFile, no shell) of a directory, then
// verified with tar -tzf — the file list is the manifest. Used by
// settings-backup and server-rebuild-backup (the latter just labels
// the same tar as a rebuild snapshot).
// checkSecurity: parses `apt list --upgradable` (execFile, 60 s
// timeout). parseAptUpgradable is pure, so the v5 test verifies it
// on a fixture without touching apt.
'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs || 120000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

async function createBackup(srcDir, outFile, label) {
  const dir = path.resolve(srcDir || process.cwd());
  let st;
  try { st = fs.statSync(dir); } catch { return { ok: false, error: `مسیر «${dir}» پیدا نشد.` }; }
  if (!st.isDirectory()) return { ok: false, error: `«${dir}» پوشه نیست.` };
  const out = path.resolve(outFile);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const r = await run('tar', ['-czf', out, '-C', path.dirname(dir), path.basename(dir)]);
  if (r.err) return { ok: false, error: `بکاپ ساخته نشد: ${(r.stderr || r.err.message).slice(0, 300)}` };
  const list = await run('tar', ['-tzf', out]);
  if (list.err) return { ok: false, error: 'بکاپ ساخته شد ولی خوانده نشد (فایل خراب است).' };
  const files = list.stdout.split('\n').filter(Boolean);
  let size = 0;
  try { size = fs.statSync(out).size; } catch { /* ignore */ }
  return { ok: true, kind: 'backup', label: label || 'backup', out, files: files.length, fileList: files.slice(0, 50), sizeBytes: size };
}

async function listBackup(outFile) {
  if (!fs.existsSync(outFile)) return { ok: false, error: `فایل بکاپ «${outFile}» پیدا نشد.` };
  const list = await run('tar', ['-tzf', outFile]);
  if (list.err) return { ok: false, error: `بکاپ خوانده نشد: ${(list.stderr || '').slice(0, 200)}` };
  const files = list.stdout.split('\n').filter(Boolean);
  return { ok: true, out: outFile, files: files.length, fileList: files.slice(0, 100) };
}

// Parse `apt list --upgradable` output. Lines look like:
//   curl/jammy-updates 7.81.0-1ubuntu1.15 amd64 [upgradable from: 7.81.0-1ubuntu1.10]
// The "Listing..." header line is skipped.
function parseAptUpgradable(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^([A-Za-z0-9.+:~-]+)\/(\S+)\s+(\S+)\s+\S+\s+\[upgradable from:\s*(\S+)\]/);
    if (m) out.push({ package: m[1], repo: m[2], version: m[3], fromVersion: m[4] });
  }
  return out;
}

async function checkSecurity() {
  const r = await run('apt', ['list', '--upgradable'], 60000);
  if (r.err && r.err.code === 'ENOENT') {
    return { ok: false, error: 'ابزار apt پیدا نشد؛ نگهبانی امنیتی فقط روی سرور دبیان/اوبونتو کار می‌کند.' };
  }
  if (r.err && !r.stdout) {
    return { ok: false, error: `بررسی به‌روزرسانی‌ها نشد: ${(r.stderr || r.err.message).slice(0, 200)}` };
  }
  const pkgs = parseAptUpgradable(r.stdout);
  let osRelease = '';
  try { osRelease = fs.readFileSync('/etc/os-release', 'utf8').match(/^PRETTY_NAME=(.*)$/m)?.[1]?.replace(/"/g, '') || ''; } catch { /* ignore */ }
  return { ok: true, kind: 'security', os: osRelease, upgradableCount: pkgs.length, packages: pkgs.slice(0, 30) };
}

module.exports = { createBackup, listBackup, parseAptUpgradable, checkSecurity };
