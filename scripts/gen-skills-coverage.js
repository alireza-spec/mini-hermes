// gen-skills-coverage.js — regenerate SKILLS_COVERAGE.md from skills.js.
// Run: node scripts/gen-skills-coverage.js
// (v5: no generator existed before — the v4 file was written by hand.
// This script is the single source of truth from now on: it reads
// listSkills() and writes the table, so the doc can never drift from
// the dispatcher again. It never touches skills.js.)
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const skills = require('../skills');
const outPath = path.join(__dirname, '..', 'SKILLS_COVERAGE.md');

const list = skills.listSkills();
const date = new Date().toISOString().slice(0, 10);

const lines = [];
lines.push('# Mini-Hermes — Skills coverage (v5)');
lines.push('');
lines.push('> Honest record, generated from `skills.js` (`listSkills()`). A skill is');
lines.push('> **WIRED** only if `runSkill()` actually calls a real implementation that');
lines.push('> does the skill’s core job. A name match, a draft text, or a near-miss');
lines.push('> helper does NOT count. **MISSING** means `runSkill()` returns an honest');
lines.push('> `{ ok:false, missing:true }` with a Persian reason — execution is never faked.');
lines.push('>');
lines.push('> `server.js` DOES load `skills.js` (v4): `/skills` shows the honest');
lines.push('> coverage and `/skill <نام> <متن>` runs a wired skill for real; the');
lines.push(`> AI prompt only lists wired skills. ${list.wired} wired / ${list.missing} missing (see below).`);
lines.push('');
lines.push(`- Total skill files: **${list.total}**`);
lines.push(`- WIRED: **${list.wired}**`);
lines.push(`- MISSING: **${list.missing}**`);
lines.push(`- Generated: ${date} (v5, from skills.js — re-run the generator after any map change: \`node scripts/gen-skills-coverage.js\`)`);
lines.push('');
lines.push('| Skill | Status | Executor (module + function) | Note |');
lines.push('|---|---|---|---|');
for (const s of list.skills) {
  const exec = s.status === 'wired' ? `${s.module} → ${s.fn}` : '—';
  const note = String(s.note || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  lines.push(`| \`${s.name}\` | ${s.status === 'wired' ? 'WIRED' : 'MISSING'} | ${exec} | ${note} |`);
}
lines.push('');
lines.push('## What MISSING means in practice');
lines.push('');
const missing = list.skills.filter((s) => s.status === 'missing');
lines.push(`The remaining ${missing.length} missing skills are: ${missing.map((s) => s.name).join(', ')}.`);
lines.push('');
lines.push('By group: social networks and music (instagram, instagram-engagement-reading,');
lines.push('instagram-page-monitoring, tiktok, x-twitter, pinterest, spotify, soundcloud,');
lines.push('song-identification-music, telegram-search-awareness) need an account, a key or');
lines.push('an API the user has not provided; email, cloudflare and supabase need a key or');
lines.push('an account too; subtitle-creation needs a transcription engine (Whisper) that');
lines.push('is not installed; bot-presentation cannot be extracted cleanly from server.js');
lines.push('(the menu builder depends on statusText/memoryText/modelPicker there);');
lines.push('news-analysis, scheduled-reports and sports-reminders-alerts were downgraded');
lines.push('in v5 because their v4 "wired" entries only called a reminder or a raw search');
lines.push('and did no analysis or report building; draft-first-workflow, credential-setup');
lines.push('and sports-recognition are not wireable as skills in this dispatcher.');
lines.push('(account-creation was in that group in v4 but IS wired in v5 via browse.js');
lines.push('signupWith — its success path needs Playwright in the codespace.)');
lines.push('Each missing skill needs a real module, key or account first; the dispatcher');
lines.push('cannot wire what does not exist.');
lines.push('');

fs.writeFileSync(outPath, lines.join('\n'));
console.log(`wrote ${outPath}: ${list.total} total, ${list.wired} wired, ${list.missing} missing`);
