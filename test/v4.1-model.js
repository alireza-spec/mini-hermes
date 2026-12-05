// v4.1 regression: the bot's brain must never be a dead model.
// 2026-12-01 probe (codespace): gemini-2.5-flash -> 404 "no longer
// available to new users" (Google directs to gemini-3.8-flash), so the
// v4 default primary silently fell through to the weak lite lane on
// every AI call. These are offline config assertions on server.js:
// the default primary is the strongest live flash, the dead model is
// guarded out even if an env var names it, the lane order is
// primary -> mid -> lite, and the /model picker offers no dead model.
// The LIVE probe (generateContent per candidate from the codespace,
// key from env, never printed) is owed by the deploy check, not here.
// Run: node test/v4.1-model.js (exit 0 = all pass)
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}

// 1. Default primary is gemini-3.8-flash (Google's directed replacement).
const primaryMatch = src.match(/process\.env\.GEMINI_MODEL \|\| '([^']+)'/);
check('default primary model is gemini-3.8-flash', primaryMatch && primaryMatch[1] === 'gemini-3.8-flash',
  primaryMatch ? `got ${primaryMatch[1]}` : 'no GEMINI_MODEL default found');

// 2. The dead model is listed and the guard exists.
check('DEAD_GEMINI_MODELS lists gemini-2.5-flash', /DEAD_GEMINI_MODELS\s*=\s*\[[^\]]*'gemini-2\.5-flash'/.test(src));
check('effectiveModel guard exists and is used for the primary',
  /function effectiveModel\(/.test(src) && /const GEMINI_MODEL = effectiveModel\(/.test(src));

// 3. The guard really swaps a dead model (evaluate the extracted guard).
const guardSrc = (src.match(/const DEAD_GEMINI_MODELS = \[[^\]]*\];[\s\S]*?function effectiveModel\(name, fallback\) \{[\s\S]*?\n\}/) || [])[0];
let guardOk = false;
let guardDetail = 'guard source not found';
if (guardSrc) {
  try {
    const fn = new Function(`${guardSrc}; return effectiveModel;`)();
    const deadSwapped = fn('gemini-2.5-flash', 'gemini-3.8-flash') === 'gemini-3.8-flash';
    const liveKept = fn('gemini-3.8-flash', 'gemini-3.8-flash') === 'gemini-3.8-flash'
      && fn('gemini-3.5-flash', 'gemini-3.8-flash') === 'gemini-3.5-flash';
    guardOk = deadSwapped && liveKept;
    guardDetail = `deadSwapped=${deadSwapped} liveKept=${liveKept}`;
  } catch (e) { guardDetail = e.message; }
}
check('effectiveModel swaps a dead primary for the fallback and keeps live models', guardOk, guardDetail);

// 4. Lane order in geminiStreamBody: primary -> mid -> lite.
const bodyIdx = src.indexOf('async function geminiStreamBody');
const body = bodyIdx >= 0 ? src.slice(bodyIdx, bodyIdx + 2500) : '';
const midPos = body.indexOf('GEMINI_MID_MODEL');
const litePos = body.indexOf('GEMINI_FALLBACK_MODEL');
check('geminiStreamBody tries the mid lane before the lite lane', midPos > 0 && litePos > midPos,
  `mid=${midPos} lite=${litePos}`);
check('mid lane defaults to gemini-3.5-flash',
  /process\.env\.GEMINI_MID_MODEL \|\| 'gemini-3\.5-flash'/.test(src));

// 5. The /model picker offers the live models and no dead one.
const picker = (src.match(/models: \[([\s\S]*?)\n  \]/) || [])[1] || '';
check('picker lists gemini-3.8-flash as default', /id: 'gemini-3\.8-flash', label: 'Flash 3\.8 \(پیش‌فرض\)'/.test(picker));
check('picker lists gemini-3.5-flash', /id: 'gemini-3\.5-flash'/.test(picker));
check('picker does NOT list the dead gemini-2.5-flash', !picker.includes('gemini-2.5-flash'));

// 6. No other default in the file still points at the dead model.
const deadDefaults = (src.match(/'gemini-2\.5-flash'/g) || []).length;
check('gemini-2.5-flash appears only in the dead-list + comments (never as a default)',
  deadDefaults <= 3, `occurrences=${deadDefaults}`);

// 7. v5: the picker offers no model Google never listed (2.0-flash is not
// in Google's models list at all — checked 2026-12-01 via the models API).
check('picker does NOT list gemini-2.0-flash (not a real model)', !picker.includes('gemini-2.0-flash'));
check('picker lists gemini-3-flash-preview', /id: 'gemini-3-flash-preview'/.test(picker));
check('picker lists gemini-3.7-flash and gemini-3.6-flash', /id: 'gemini-3\.7-flash'/.test(picker) && /id: 'gemini-3\.6-flash'/.test(picker));

// 8. v5: probe candidates include the preview lane + the 3.6/3.7 lanes.
check('MODEL_CANDIDATES includes gemini-3-flash-preview', /MODEL_CANDIDATES = \[[^\]]*'gemini-3-flash-preview'/.test(src));
check('MODEL_CANDIDATES includes gemini-3.7-flash and gemini-3.6-flash', /'gemini-3\.7-flash'/.test(src) && /'gemini-3\.6-flash'/.test(src));
check('MODEL_CANDIDATES does NOT include gemini-2.0-flash', !/MODEL_CANDIDATES = \[[^\]]*'gemini-2\.0-flash'/.test(src));

// 9. v5: probe blacklists 404 models and retries 429/503 once.
check('probe blacklists 404 models (PROBE_DEAD)', /PROBE_DEAD\.add\(model\)/.test(src));
check('probe retries 429/503 once (attempt loop)', /attempt < 2/.test(src) && /r\.status === 429 \|\| r\.status === 503/.test(src));

// 10. v6.1 latency bound, tightened v6.4 failover-speed — 5 s first
// byte, 10 s total call budget, max 3 attempts (a plain "سلام" must
// not burn 15 s inside Gemini before the fallback lanes start —
// phone test 2026-12-05: "retry backoff (2/3)" at 15 s).
check('geminiStreamBody bounds the call: 5 s first byte, 10 s total, max 3 attempts',
  /FIRST_BYTE_MS = 5000/.test(src) && /CALL_BUDGET_MS = 10000/.test(src)
  && /MAX_CALL_ATTEMPTS = 3/.test(src) && /firstByteTimer/.test(src));

// 10b. v6.4 failover-speed: a fast overload error gets exactly ONE
// same-model retry on the primary (second key) — and a hang never
// retries the same model (the catch path breaks to the next model).
check('primary 429/503/5xx retries the same model at most once (second key only)',
  /mi === 0 && i \+ 1 < keyCount && \(res\.status === 429 \|\| res\.status >= 500\)/.test(src));

// 11. v5: scheduled re-probe every 6 h + re-probe after AI failure.
check('scheduled re-probe every 6 h', /6 \* 60 \* 60 \* 1000/.test(src));
check('re-probe after AI failure (throttled 30 min)', /lastReprobeAt/.test(src) && /30 \* 60 \* 1000/.test(src));

// 12. v5.1: a failed re-probe keeps the previous primary instead of
// wiping the known-good startup verdict (proven by local-test: the
// 500-test's re-probe ran while the stub was failing and nulled the
// primary, so /status lost the live model). Only a 404-proved-dead
// primary is dropped.
check('failed re-probe keeps previous primary (logs keeping previous primary)',
  /keeping previous primary=/.test(src));
check('failed re-probe drops the primary only when 404-proved dead',
  /PROBE_DEAD\.has\(MODEL_PROBE\.primary\)/.test(src));
check('failed re-probe no longer unconditionally nulls the primary',
  !/MODEL_PROBE\.primary = null;\n  console\.log\('\[mini-hermes\] model probe: NO model answered/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
