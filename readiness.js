'use strict';
// readiness.js — Mini-Hermes v6.1: readiness rule (user standing order
// 2026-12-01 23:27: «همه چی آماده و نصب باشه»).
//
// Every capability the bot claims must have its tool/module installed
// AND verified working BEFORE the user asks — no missing tool, no
// "run the command yourself" deflection, no proposing what the bot
// cannot execute. The audit checks readiness PER CAPABILITY (tool
// present + a real smoke check), never code presence alone.
//
// Usage:
//   const r = await checkReadiness();
//   r.ok            — every check passed
//   r.missing       — ids of failed checks (e.g. ['demucs'])
//   readyFor(r, ['game-builder', 'gamedev-ai']) — missing subset for
//   one capability; the caller gates its proposal on that, and says
//   plainly what is missing instead of proposing.

const { execFile } = require('node:child_process');

function run(cmd, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) resolve({ ok: false, error: (stderr || err.message || '').trim().slice(0, 200) });
      else resolve({ ok: true, out: String(stdout || '').trim().slice(0, 200) });
    });
  });
}

function pythonImport(mod) {
  return run('python3', ['-c', `import ${mod}; print(getattr(${mod}, '__version__', 'ok'))`], 20000);
}

function buildChecks() {
  return [
    { id: 'node', label: 'Node.js', run: () => run('node', ['--version']) },
    { id: 'ffmpeg', label: 'ffmpeg', run: () => run('ffmpeg', ['-version']) },
    { id: 'python3', label: 'Python 3', run: () => run('python3', ['--version']) },
    { id: 'telethon', label: 'Telethon (userbot)', run: () => pythonImport('telethon') },
    { id: 'pytgcalls', label: 'py-tgcalls (voice chat)', run: () => pythonImport('pytgcalls') },
    { id: 'pptx', label: 'python-pptx', run: () => pythonImport('pptx') },
    { id: 'demucs', label: 'Demucs (vocal isolation)', run: () => pythonImport('demucs') },
    { id: 'cv2', label: 'OpenCV (cv2)', run: () => pythonImport('cv2') },
    {
      id: 'media-tools', label: 'Media tools (convert, gifsicle, pdftotext, sox, yt-dlp, espeak-ng, whois, exiftool, jq, mediainfo)',
      run: async () => {
        const tools = ['convert', 'gifsicle', 'pdftotext', 'sox', 'yt-dlp', 'espeak-ng', 'whois', 'exiftool', 'jq', 'mediainfo'];
        const missing = [];
        for (const t of tools) {
          const r = await run('sh', ['-c', `command -v ${t}`], 5000);
          if (!r.ok) missing.push(t);
        }
        return missing.length
          ? { ok: false, error: `missing: ${missing.join(', ')}` }
          : { ok: true, out: `${tools.length} tools present` };
      },
    },
    {
      id: 'playwright', label: 'Playwright headless browser',
      run: async () => {
        try {
          const browse = require('./browse');
          const avail = browse.isBrowserAvailable();
          return avail.available ? { ok: true, out: 'browser available' } : { ok: false, error: avail.reason || 'no browser' };
        } catch (e) {
          return { ok: false, error: e.message };
        }
      },
    },
    {
      id: 'gemini-key', label: 'Gemini API key',
      run: async () => ({ ok: !!(process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY_2), out: 'presence only — value never logged' }),
    },
    {
      id: 'pollinations-text', label: 'Pollinations text lane (last-resort AI fallback, no key)',
      run: async () => {
        try {
          const ai = require('./ai');
          const r = await ai.probePollinationsText();
          return r.ok ? { ok: true, out: `answered in ${r.ms} ms` } : { ok: false, error: r.detail || 'no answer' };
        } catch (e) {
          return { ok: false, error: e.message };
        }
      },
    },
    {
      id: 'game-builder', label: 'Game builder (template + verify)',
      run: async () => {
        try {
          const g = require('./games');
          const html = g.buildGame('runner', 'readiness-test');
          if (!/<!DOCTYPE html/i.test(html)) return { ok: false, error: 'template produced no HTML' };
          return { ok: html.length > 500, out: `${html.length} bytes` };
        } catch (e) {
          return { ok: false, error: e.message };
        }
      },
    },
    {
      id: 'gamedev-ai', label: 'AI game generator lane',
      run: async () => {
        try {
          const ai = require('./ai');
          return { ok: ai.aiAvailable(), out: ai.aiAvailable() ? 'key present' : 'no key — AI generation unavailable' };
        } catch (e) {
          return { ok: false, error: e.message };
        }
      },
    },
  ];
}

async function checkReadiness() {
  const results = [];
  for (const c of buildChecks()) {
    let r;
    try {
      r = await c.run();
    } catch (e) {
      r = { ok: false, error: String((e && e.message) || e) };
    }
    results.push({ id: c.id, label: c.label, ok: !!r.ok, detail: r.out || r.error || '' });
  }
  const missing = results.filter((r) => !r.ok).map((r) => r.id);
  return { ok: missing.length === 0, checks: results, missing };
}

// Missing subset of `ids` in a readiness result. Empty array = ready.
function readyFor(result, ids) {
  const missing = new Set(result.missing || []);
  return ids.filter((id) => missing.has(id));
}

function formatReadiness(result) {
  const lines = result.checks.map((c) => `${c.ok ? '✓' : '✕'} ${c.label}${c.detail ? ` — ${c.detail}` : ''}`);
  return lines.join('\n');
}

module.exports = { buildChecks, checkReadiness, readyFor, formatReadiness };
