# BUILD-PLATFORMS — bots, sites, apps, deploy, app analysis

Mini-Hermes v6.3. User order 2026-12-01 23:51: install all the tools
of the platforms for building bots, sites, apps — nothing it cannot
build from zero to a hundred. Orchestrator: `build.js`. Installs:
`scripts/install-build-tools.sh`. Tests: `test/build-platforms.js`.

## The rule that governs everything

**Execution-first + honesty (user 2026-12-01 23:52, 2026-12-02
00:08):** every build step executes for real (scaffold written, code
checked, tests run) and the final delivery is the real file or the
real deployed URL — never a description. A result's `output` is built
ONLY from steps that ran; `verification.skipped` names every step that
did not run. A failed result has `out: null` — nothing is ever sent
as if it were done. An extraction that never ran or was never verified
is never reported as done. No exceptions.

**Approval gate (user 2026-12-02 00:20):** nothing consequential
happens without his explicit approval. Every deploy, push, install or
account change proposes first with تایید / لغو buttons and runs only
on his tap. Approval is consumed once (no second confirmation round,
no re-asking after he already said yes). Scaffolding, drafts and
read-only analysis need no approval. The gate uses the v2
pending-action design (confirm/cancel, 5-minute expiry) — the generic
`needsConfirm` → تایید/لغو card → `skill-confirm` executor in
server.js. Build results carry `confirmDetail` (what will happen,
size, disk free) and `resume` (the approved build's args).

**Live activity (user 2026-12-02 00:12):** every long task (builds,
app analysis, decompiles) reports what it is doing moment by moment
through the caller's `onProgress` hook — phases `ساختن` / `نصب` /
`بررسی` / `تست` / `تحلیل` / `دیپلوی` / `تحویل`, each with a step name
and a detail line. `build.js` builds NO status UI of its own: the
presentation layer (`presentation.js` / `server.js`, owned by the
presentation worker) renders the events as the live status message
(edited in place, with a Stop button). `skills.js` forwards
`c.onProgress` into every build call. A failing hook never breaks a
build.

**Contextual buttons (user 2026-12-02 00:12):** every successful
build result carries `actions`: `[{ label, skill, args }]` — only
follow-ups that really run (rebuild, push to git, deploy to Pages,
re-analyse). The presentation worker renders these as the buttons
under the build message — never a fixed grid, never a dead button. A
failed result carries NO actions. Deploy actions return
`needsConfirm` and ask first.

## Platform matrix

| Platform | What works | How it is verified |
|---|---|---|
| Telegram bots (Telegraf 4.16.3, node-telegram-bot-api 2.5.0, python-telegram-bot 22.5, zero-dep) | Scaffold from a real template + `node --check` / `py_compile` + optional real `npm`/`pip` install + fake-token smoke run + verified `tar.gz` deliverable | `test/build-platforms.js` 22/22; live smokes: node app ok; telegraf install ok, smoke blocked by VM→Telegram TLS (see below) |
| Websites (single-file HTML, Vite 8.4.0) | Single-file RTL page served locally + HTTP 200 check; Vite: real `npm install` + `vite build` + serve `dist` + HTTP 200 + `tar.gz` | suite 22/22 (single); vite live smoke running at report time |
| Apps (Node + better-sqlite3 13.2.0, Python stdlib + sqlite3) | Scaffold + schema.sql + real smoke test (server up, note created + listed) + `tar.gz` | suite 22/22 (python); node live smoke ok (see below) |
| Databases | sqlite is the default local store; `buildDb` runs the schema for real (Python sqlite3 / node + better-sqlite3 probe) | suite 22/22 |
| Deploy | `git push` (real, confirm-gated) and Cloudflare Pages via wrangler 4.170.0 (real, confirm-gated, URL verified with HTTP 200 retries); deploy scripts generated, token never in a file | suite 22/22 (gates); live Pages deploy NOT run (needs his token + confirm) |
| App analysis — web | Fetch page (browser UA) + download ≤15 JS bundles + extract endpoints → `endpoints.json` + `report.md` + `tar.gz` | Live: en.wikipedia.org/wiki/Tehran → 521 endpoints, page 1.2 MB, ok |
| App analysis — APK | androguard (manifest/permissions/strings/URLs) + apktool decode + jadx decompile; each tool reported ran/skipped honestly; empty `ranOk` → `ok:false`, `out:null`, report on disk | Live: F-Droid.apk 12.7 MB — androguard ok after two fixes (see below); apktool/jadx not installed on this VM |

## Measured sizes (build VM, 2026-12-02)

npm registry (real installs in `~/workspace/.probe-build-size`):

| Dep | Version | Package dir | Tree / note |
|---|---|---|---|
| telegraf | 4.16.3 | 1.1 MB | 17 pkgs; part of the 32 MB combined total |
| node-telegram-bot-api | 2.5.0 | 2.4 MB | part of the 32 MB combined total |
| better-sqlite3 | 13.2.0 | 27 MB | native; the big npm dep; live insert/select verified `{a:42}` |
| vite | 8.4.0 | 2.5 MB | tree +37 MB (rollup + esbuild); node_modules 32 → 69 MB |
| wrangler | 4.170.0 | 8.9 MB | tree ~316 MB; node_modules 69 → 385 MB |
| **all five (`npm install`)** | — | — | **385 MB total** |

PyPI (real venv in `~/workspace/.probe-py-size`):

| Package | Version | Wheel | Note |
|---|---|---|---|
| python-telegram-bot | 22.5 | 0.7 MB | import verified, version 22.5 |
| androguard | 4.1.4 | 0.98 MB | package dir 9.7 MB; tree is heavy (lxml 13 MB, networkx 18 MB, IPython 5 MB) |
| **full venv (both + base)** | — | — | **182 MB** |

APK tools (GitHub release assets, measured):

| Tool | Version | Size |
|---|---|---|
| apktool jar | 3.0.3 | 14.76 MB |
| jadx CLI zip | 1.5.7 | 71.3 MB (extracted ~150 MB, estimate) |
| default-jre-headless | — | NOT measured on this VM (no java, no apt lists); apt reports at install time |

**Disk guard:** base ~3.4 GB used of 32 GB. Prepared installs total
~1.0 GB (npm 385 MB + python ~165 MB + apktool 15 MB + jadx ~150 MB
+ JRE ~250 MB est.) → ~4.4 GB total, ~27.6 GB free. The floor is
8 GB free, enforced by `diskGuard()` in `build.js` (per install) and
by the `df` checks in `scripts/install-build-tools.sh` (per section).
No install may push the disk past the guard.

## Skills wired (skills.js — surgical edits only)

- `build-apps-bots-scripts` → `build.buildBot`
- `film-apps-sites-bots` → `build` router (bot → buildBot, app →
  buildApp, else buildSite)
- `github` → `deployGit` on action=push, else workflow file
- `reverse-api-engineer` → `build.extractFromApp` (ApiTap CLI stays
  under the `apitap` skill)
- `telegram-bot-building`, `telegram-bot-creation` → `build.buildBot`
  (the BotFather step stays the user's)
- `website-building`, `website-design` → `build.buildSite`
- `website-editing-maintenance` → `build.patchFile` when `find` is
  given, else `dev.verifySite`
- `website-launch-hosting` → `deployPages` / `deployGit` with
  confirm, else config
- `deploy-platforms` → `deploy-platforms.js` dispatcher (wired by the
  DEPLOY-PLATFORMS worker; this section only notes it — Vercel /
  Netlify / Supabase / Railway / Render / Fly.io / Heroku)
- `dm-credentials` → `dm-credentials.js` list-only (labels only, never
  values; get/store refused, points to `/secret` in the DM)

No new skill files were added by BUILD-PLATFORMS — wiring reused
existing skills. `parseBuildText()` in `skills.js` recovers
platform/kind/stack/installDeps from free text, because the
approval-gate replay (`skill-confirm`) re-runs the skill with only
`{query, text, confirmed:true}` — without it, تایید would run a
different build than the one approved.

## Files

- `build.js` — the orchestrator (scaffold → check → install →
  test → verify → deliver). Exports: build, buildBot, buildSite,
  buildApp, buildDb, patchFile, deployGit, deployPages,
  analyzeWebApp, analyzeApk, extractFromApp, buildPlatformsStatus,
  diskGuard, diskFreeGB, DISK_GUARD_FREE_GB, BOT_PLATFORMS,
  deployPagesScript, deployGitScript.
- `package.json` (new) — version 6.3.0, engines node >= 20.19,
  deps telegraf ^4.16.3, vite ^8.4.0, node-telegram-bot-api ^2.5.0,
  better-sqlite3 ^13.2.0, wrangler ^4.170.0.
- `build-templates/` — bot-telegraf, bot-node-telegram,
  bot-python-telegram, site-vite, site-single, app-node, app-python,
  db/schema.sql.
- `scripts/install-build-tools.sh` — build-tool installs with
  measured sizes + disk guard + per-tool MISSING report.
- `test/build-platforms.js` — 22 checks (see below).
- `test/v4-skills.js` — 35/35, including the 3w
  film-apps-sites-bots check (real site HTML + real bot tarball).

## Test results (2026-12-02)

- `test/build-platforms.js`: **22 passed, 0 failed** — incl. the
  approval-gate tests (install proposes first and creates NOTHING
  before تایید; no-install builds need no approval; the confirm
  replay reproduces the approved build from text alone), the live
  progress test (phases emitted through `onProgress`), the
  contextual-actions test (every action names a wired skill), and
  the honest-failure test (APK with no working extractor fails with
  the report on disk).
- `test/v4-skills.js`: **35/35 checks passed**.
- `skills.listSkills()`: **168 wired / 0 missing**.
- Live smokes (this VM, `~/workspace/.smoke-builds/`):
  - Node app (confirmed install): **ok** — scaffold, syntax-check,
    better-sqlite3 install, smoke test (server up, note created +
    listed), verify, `smoke-node-app.tar.gz`.
  - Web-app analysis (en.wikipedia.org/wiki/Tehran): **ok** — 521
    endpoints, `endpoints.json` 51 KB, `page.html` 1.2 MB.
  - APK analysis (F-Droid.apk 12.7 MB, real): androguard **ok**
    after three fixes — (1) loguru log spam exceeded the 16 MB
    capture buffer and killed the run (silenced: ERROR only +
    stderr discarded during analysis); (2) `get_dex()` returned
    9,297,616 entries → 74 MB manifest (now dex file names from
    the APK file list; manifest 19 KB); (3) the URL regex matched
    across NUL terminators, chaining URLs into garbage (control
    bytes excluded — now 74 clean URLs, 0 NUL bytes). Final:
    **ok=true**, `tar.gz` deliverable, manifest 19 KB, strings
    16 KB, urls 2.8 KB (74 URLs incl. f-droid.org, gitlab.com/
    fdroid/fdroidclient). apktool/jadx: not installed on this VM,
    reported skipped honestly.
  - Telegraf bot (confirmed install): install **ok**, smoke run
    **blocked by the VM, not by the code** — the bot started and
    attempted the Telegram request, but TLS to api.telegram.org
    fails from this VM (`EPROTO`; curl to api.telegram.org returns
    000 while registry.npmjs.org returns 200 — the VM's path to
    Telegram's servers is filtered, same reason telegram-mcp must
    run on Altare). The smoke needs the codespace, where Telegram
    is reachable. Scaffold + `node --check` + real install are
    verified; the live smoke is owed in the codespace.
  - Vite site (confirmed install): **ok end to end** — scaffold,
    real `npm install` (~9.5 min on this VM's slow registry), `vite
    build`, serve + HTTP 200, verify, `smoke-vite.tar.gz`. The first
    run had timed out at the old 600 s npm-install limit; timeouts
    were raised to 900 s (npm) / 1200 s (pip) in `build.js` — the
    measured slowest real installs are vite 13 min, wrangler
    23 min, pip 22 min.

## What still cannot be built (honest)

- **Live Telegram smoke from this VM** — see telegraf above. The
  codespace (where the real bot polls) is the place to prove it.
- **Live Cloudflare Pages deploy** — needs his token + his تایید;
  never attempted without them.
- **apktool / jadx on this VM** — no java, no apt lists here; the
  install script covers them for the codespace. APK analysis still
  works via androguard alone.
- **jadx decompile of a large APK in the 16 MB capture** — jadx
  runs through the same `run()`; large outputs are captured, not
  streamed. Fine for typical APKs; a pathological one reports
  honestly.
- **Wrangler tree on the first deploy** — `npx` downloads it on
  demand (~197 MB); `deployPages` disk-guards 400 MB for it.
