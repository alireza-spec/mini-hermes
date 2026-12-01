# Mini Hermes — v6

A minimal Telegram bot — a light version of Hermes that answers in
private chats and in groups. Long polling (`getUpdates`), Node.js.
It answers in short, human, colloquial Persian — with a light version
of Silco's voice (low, slow, deliberate, dry wit, loyal).

No inbound HTTP, no webhook, no public URL: the bot polls Telegram, so it
works in a GitHub Codespace (whose URL changes on every start) and on any
machine with outbound internet.

**v6 status:** built 2026-12-01, local tests **850 checks, 849 pass**
(`node test/local-test.js` 219/219 + 20 suites 630/631; the 1 failure
is a flaky live-network timeout in test-v5-skills.js — Wikipedia fetch
timed out from this VM, passes on retry).
NOT pushed, NOT started — the user is told when it is pushed and
decides himself whether to turn it on.

## v6.2 — JellyKit tools (140/140 skills)

User order 2026-12-01 23:23: wire JellyKit's tools into Mini-Hermes
(jellykit.site — 617 free client-side tools, no sign-up, no upload).
Local tests: `node test/v6.2-jellykit.js` **40/40 pass, 3 skipped**
(the 3 skipped are the LIVE browser smoke tests — no browser on this
VM; they must run in the codespace before the user tests).

1. **New module `jellykit.js`** (1,069+ lines): a 35-tool catalog.
   **Native first** (no browser round-trip): 17 text tools in pure Node
   (base64, hash MD5/SHA-1/256/384/512 + HMAC, UUID v4/v7, JSON
   format/minify, case, URL, HTML entities, word count, find-replace,
   regex, password, CSV↔JSON, unit converter, JWT decoder,
   YAML formatter via PyYAML) and 8 file tools with the box's own tools
   (image convert/resize/compress via ffmpeg/ImageMagick; PDF
   merge/split via pypdf, to-text via pdftotext, to-images via
   pdftoppm, images-to-PDF via Pillow). **Browser** for the long tail
   the bot lacks (PDF compress/rotate, QR, palette, colour extract,
   text/markdown-to-PDF, image filters, favicon): the headless browser
   opens the real JellyKit page, fills it, runs it, returns the real
   result — and fails honestly when the page cannot be driven.
   **Registry** `jellykit-registry.json` (445 tools from the site's own
   registry + `pdf-rotate`, verified live HTTP 200): any registered id
   can be attempted through the generic browser driver.
2. **New skill `jellykit-tools`** (skills/jellykit-tools.md) — the 140th
   skill. `skills.js` wires it (`runJellykitTool`); coverage is
   **140 wired / 0 missing** at v6.2 time. The runSkill "not in the
   list" error and the coverage generator now use the total
   dynamically instead of a hardcoded ۱۳۹.
3. **New command `/jellykit`** (list categories, or `/jellykit <tool>`
   to run one) and **smart-mode routing** (`parseJellykitRequest`):
   free text like «عکس رو به webp تبدیل کن», «هش sha256 این متن رو
   بده», «۵ کیلومتر به متر چنده؟» reaches the right tool. Imperative
   only — bare statements and complaints («هش کار نمی‌کنه») fall
   through to the AI. File tools use the DM working file; in groups
   they are DM/owner only.
4. **NOT wired (honest)**: photo-editor, pdf-editor, pdf-studio,
   markdown-editor (interactive multi-step editors), webcam-photo
   (needs a camera), encrypt-file / decrypt-file (need a password via
   the secure flow, never chat), pdf-sign (interactive placement).
5. **Bugs found and fixed by the v6.2 tests**: `nativeYaml` dumped
   JSON instead of YAML (now `yaml.dump`); `pdf-to-text` returned
   ok:true with empty output on a text-less PDF (now an honest
   failure); `runInBrowser` gated on browser availability even with
   an injected session (test sessions now bypass the gate).
6. **Patch script** `scripts/apply-jellykit-server-patch.js`
   (idempotent, anchor-based): applies the three server.js inserts
   (require, `/jellykit` case, smart-mode intercept) and can be
   re-applied onto a newer server.js.

## v6.3 — BUILD-PLATFORMS (bots / sites / apps / deploy / app analysis)

User order 2026-12-01 23:51: install all the tools of the platforms
for building bots, sites, apps — nothing it cannot build from zero
to a hundred. Orchestrator `build.js`, installs
`scripts/install-build-tools.sh`, docs `docs/build-platforms.md`.
Local tests: `node test/build-platforms.js` **22/22 pass**,
`node test/v4-skills.js` **35/35 pass** (168 wired / 0 missing).

1. **Telegram bots** — Telegraf 4.16.3, node-telegram-bot-api 2.5.0,
   python-telegram-bot 22.5, zero-dep: real templates in
   `build-templates/`, `node --check` / `py_compile`, optional real
   install, fake-token smoke run, verified `tar.gz` deliverable.
2. **Websites** — single-file HTML (served + HTTP 200) and Vite
   8.4.0 (real `npm install` + `vite build` + serve `dist`).
3. **Apps** — Node + better-sqlite3 13.2.0 and Python stdlib +
   sqlite3, each with a real smoke test (server up, note created +
   listed). sqlite is the default local store.
4. **Deploy** — real `git push` and Cloudflare Pages via wrangler
   4.170.0, both confirm-gated, token never in a file.
5. **App analysis** — web apps (fetch + JS bundles → endpoints,
   live: 521 endpoints from en.wikipedia.org/wiki/Tehran) and APKs
   (androguard + apktool + jadx; live: F-Droid.apk 12.7 MB via
   androguard). Every claim backed by a real file on disk.
6. **Approval gate** (user 2026-12-02 00:20): every install, deploy
   and push proposes first (تایید/لغو) and runs only on his tap;
   approval consumed once. Scaffolding and read-only analysis need
   no approval.
7. **Live activity + contextual buttons** (user 2026-12-02 00:12):
   long tasks emit phases through `onProgress` (the presentation
   layer renders the live status message — `build.js` builds no UI
   of its own); results carry `actions` (rebuild / push / deploy /
   re-analyse) — only real follow-ups, never a dead button.
8. **Disk guard** (Altare lesson): every install measured first —
   npm all five deps 385 MB total, python venv 182 MB, apktool jar
   14.76 MB, jadx zip 71.3 MB; ~4.4 GB total of 32 GB, ~27.6 GB
   free, floor 8 GB free enforced per install.
9. **Honest limits**: the telegraf live smoke cannot run from this
   VM (TLS to api.telegram.org is filtered here — the codespace is
   where Telegram is reachable); live Pages deploy needs his token
   + تایید; apktool/jadx need java (in the install script for the
   codespace).

## v6 — what changed (and why)

v5 phone test (2026-12-01 20:41–21:00) found: streaming still dead,
`/userbot` install failing, subtitle auto-fix claiming "fixed" with
0 blocks changed, and the user ordered the next version to cover
ALL modules/sections/tools/capabilities. v6 is that version.

1. **Skills parity: 139 wired / 0 missing of 139** (was 118/21 in
   v5, 121/18 in the merged v5 tree). All 21 formerly missing are
   wired for real — no stubs: new modules `social.js` (Instagram/
   TikTok/X/Pinterest/SoundCloud/Spotify), `cloud.js` (Cloudflare +
   Supabase), `email.js` (Gmail), `drafts.js` (draft → review →
   send), `credential.js` (transient secure intake), `reports.js`
   (scheduled reports built live), `music.js` (AudD song ID),
   `tgsearch.js` (search across what the bot can see),
   `presentation.js` (live menu entry point), `alerts.js` (sports
   alerts driven by the live feed). Where a key/account is genuinely
   required the skill names it honestly; where a keyless route
   exists it uses it. The 3 skills the merged v5 tree had wired
   thinly (news-analysis, scheduled-reports, sports-reminders-alerts
   — they only called a generic helper) are now wired properly:
   real AI analysis, real report builder, real live-feed alerts.
   See `SKILLS_COVERAGE.md` (regenerated from `listSkills()`).
2. **Streaming actually works — diagnosed, not just reworded.**
   The v5 RTMP path never streamed because the user sends the media
   link and the rtmps key as two separate messages and nothing
   remembered the first half. `stream.js` now pairs halves across
   messages per chat (30 min), probes the file with ffprobe and
   transcodes non-FLV streams to h264/aac, and a push is "live"
   only after its first progress line proves bytes are flowing to
   the ingest (v6.4 flow gate, 30 s max wait — the old "alive after
   5 s = live" announced playback on pushes that never moved a
   byte). A stall watchdog flips a push whose bytes stop moving to
   "error" and tells the user, and every push writes a JSONL log to
   logs/rtmp-push-<id>.jsonl — the 2026-12-02 phone test left zero
   evidence because push state lived only in memory. Proven with a
   real 10 s push to the user's rtmps key: 118,231 bytes reached the
   ingest with server acks. The panel no longer blames the userbot
   for RTMP (it needs no login), and the voice-chat path's stale
   login cache is fixed.
3. **Installs work: vendored wheels + in-chat install.** The
   codespace egress proxy breaks pypi.org, which is why
   `/userbot` install and python-pptx always failed. `vendor/`
   now carries 22 wheels (Telethon 1.45.0, py-tgcalls 2.3.3 +
   ntgcalls, python-pptx 1.0.2 + deps, SHA256SUMS) and
   `scripts/install-userbot.sh` installs offline with `--no-index`
   — failures are loud now, never silenced. `install.js` adds
   in-chat install ("تلتون نصب کن" → real install + verified
   present). Demucs is honestly uninstallable by this route
   (torch ~190 MB, no apt package) and is marked so, never faked.
4. **Subtitle fixer tells the truth.** The v5 fixer repaired only
   3 of 7 defect kinds and the caption still said "اصلاح شد" with
   0 blocks changed. v6 repairs duplicates (dropped) and long
   lines (split ≤42 chars) too; a 0-change fix now answers "هیچ
   بلوکی عوض نشد" with the reason per remaining defect kind, and
   no file is sent when nothing changed. Verified on a real SRT:
   7 defects → 2 (both unfixable kinds).
5. **Scheduler delivers reports/alerts.** `server.js` now handles
   the scheduler's `report` events: reports are rebuilt live at
   fire time (`reports.buildReport`), sports alerts re-run
   `alerts.checkAlerts` and send only on a real change (a
   no-change check stays silent). Before this, a report event
   would have been sent as "یادآوری: undefined".

## v5 — what changed (and why)

v3 went live 2026-12-01 ~15:29 and the user turned it off again at
18:06: «خیلی ضعیفه عملکردش اصلا راضی نیستم» — very weak, not
satisfied at all. v5 is the careful rebuild («با دقت درست کن»):
every skill and tool verified for real, by running it — nothing
marked done from reading code alone.

1. **The brain is probed live at startup, not assumed.** v4.1
   already defaulted to gemini-3.8-flash with a dead-model guard,
   but nothing ever tested whether it answers. Now `probeModels()`
   pings each candidate (non-streaming, max_tokens 1, 12 s per
   attempt, 60 s total budget) and picks the first HTTP 200 with
   real choices as primary; 404 retires a model for the boot,
   429/503 retried once after 5 s, re-probe every 6 h and after
   an exhausted AI call. Real probe with a live key (2026-12-01
   ~18:20): 3.8-flash 503 (2.4 s), 3.7-flash 503 (6.1 s),
   3.6-flash answered but took 92 s, 3.5-flash timed out after
   2 min, 3-flash-preview answered in 5.1 s, 3.5-flash-lite in
   1.8 s — so right now only lite + 3-flash-preview answer
   promptly, and the probe discovers that live at every boot.
   A failed re-probe keeps the previous known-good primary
   (v5.1 fix). Each AI call also has a 45 s first-byte timeout
   per lane, so one overloaded model can no longer stall a chat
   call for minutes. `/status` shows the probed-live model and
   warns plainly when only lite answers. gemini-2.0-flash was
   removed from the picker — it is not in Google's models list
   at all. Caveat: the probe ran with the connector's key, not
   the bot's own Codespaces keys — the bot's startup probe at
   deploy time is the final proof for those keys.
2. **Web search works again.** DuckDuckGo HTML and Lite BOTH
   return HTTP 202 with zero results from datacentre IPs
   (bot-check, probed 2026-12-01) — that is why the bot said
   "I don't know". `searchWeb` now falls back to Bing RSS
   (`/search?format=rss`), verified live the same day: 8 real
   results with real links for "tehran weather". All three dead
   → honest failure, never invented results.
3. **Skills parity: 118 wired / 21 missing of 139** (was 84/55).
   New modules: `ai.js` (standalone AI text helper for skills),
   `telegram.js`, `subtitles.js` (SRT/VTT/ASS parse/convert/audit/
   shift + silencedetect sync), `secrets.js`, `memstore.js`,
   `calendar.js`, `sports.js`, `wiki.js`, `tempmail.js`,
   `backup.js`. All 22 quick wins + 14 of 15 medium skills wired
   (bot-presentation stays missing — the menu builder is not a
   clean move). The 21 missing are honest: 14 need a key/account
   the user has not provided (email, cloudflare, supabase,
   instagram×3, tiktok, x-twitter, pinterest, spotify, soundcloud,
   song-identification, subtitle-creation, telegram-search-
   awareness), 3 are not wireable as tools, 1 is bot-presentation,
   3 were downgraded as mislabelled (news-analysis,
   scheduled-reports, sports-reminders-alerts — they only called
   a generic helper). See `SKILLS_COVERAGE.md` (regenerated from
   `listSkills()` by `scripts/gen-skills-coverage.js`).
4. **Knowledge sources that were README-only are real now.**
   WHO via the GHO API (verified live: Iran life expectancy 2023
   77.7 years); TMDB TV search/details/schedule (verified live:
   Breaking Bad 1396, 5 seasons, 62 episodes); Transfermarkt
   player search via plain fetch (verified live: 32 rows for
   "ronaldo"); SID / Magiran / Civilica / Varzesh3 as real
   browser functions (parser-tested on fixtures — live browser
   verification is still owed in the codespace, they block curl);
   signup via `signupWith` (same challenge-stop rules as login).
   Varzesh11 / Metrica are NOT implemented — both unreachable
   from this VM with no verified search URL to parse.
5. **Mock escape hatches are gated.** `BROWSER_DRIVER=mock`,
   `STREAM_MOCK`, `GAME_SMOKE_MOCK`, `DEMUCS_MOCK` now take
   effect only with `MINI_HERMES_TEST_MOCKS=1` also set (new
   `mocks.js`); a stray mock var logs a loud startup warning
   and is ignored. Tests set the flag explicitly.
6. **Anti-fake now covers free-text AI answers too.**
   `work.flagUnverifiedClaims` appends one honest line when the
   model claims a file/task completion («ساختم»، «ذخیره شد»…)
   while no tool ran that turn and the user asked for a file
   action — pure chat is untouched. `heal.js` is wired for real
   (`recordDiagnosis`, last-diagnosis line in `/status`).
7. **Group-call streaming daemon is supervised.** The server
   starts `userbot/stream.py --serve` at boot when Telethon and
   a session exist (max 3 restarts, stopped on shutdown);
   otherwise `/status` says plainly why it is unavailable. The
   real join/play path is still unproven live — only the
   supervisor logic is unit-tested.
8. **Install route for a running codespace.**
   `scripts/install-all-tools.sh` checks every tool first and
   runs the setup script only if something is missing, then
   prints a per-tool table. The v3 "tools missing on the live
   box" gap is a script-run gap, not a script gap: the setup
   script already installs LibreOffice, yt-dlp, espeak-ng,
   whois, doc libs, Playwright, Demucs, ApiTap, telethon.

Still open after v5: live browser verification of SID / Magiran /
Civilica / Varzesh3 / Transfermarkt-fallback / signup in the
codespace; live userbot login + group-call join/play smoke test
with a real account; the bot's own-keys model probe at first
boot; Varzesh11 / Metrica (need a reachable page first);
bot-presentation extraction; telegram-mcp sidecar. CosmoX probe
FAILED 2026-12-01 ~17:08 — do NOT wire it (see v4.1 note).

## v4.1 — what changed (and why)

v4 went live 2026-12-01 ~17:21 and the user phone-tested it
17:32–17:38. Eight defects, all fixed here:

1. **Streaming works BOTH ways now (RTMP ingest).** v4 said
   "group-only" in DM and "userbot not logged in" in the group.
   Now a media link + an `rtmps://` key in DM or in a group
   downloads the file for real and pushes it with ffmpeg
   (`-re -i file -c copy -f flv <key>`) — no login needed. The
   userbot voice-chat path stays as the alternative for group
   calls. The key is never logged or shown in full.
2. **No more refusals.** "یه backgammon درست کن" fell to the AI,
   which hallucinated "ابزار نصب نیست". Game-build phrasing now
   routes to the real builder first, and backgammon is a real
   playable game (full rules + computer AI, verified before
   delivery). Other "can't" paths name exactly what is missing
   and what would fix it.
3. **/start can never be hijacked.** A slash command now cancels
   every pending prompt first (the weather/currency prompts had
   no `/` guard and swallowed it); /start always shows the
   welcome card.
4. **Bare links never reach the AI.** A bare `rtmps://` key with
   no intent words used to fall to the model, which answered
   nonsense ("دعوتت دارم"). Link-bearing messages now route to
   the stream handler; empty quick-action prompts are refused
   plainly instead of being sent to the model blank.
5. **Live tools in the box.** /status reported yt-dlp, espeak-ng,
   whois, py:docx/openpyxl/pypdf/pptx/demucs/cv2, playwright and
   browserShell as missing — the setup script already installs
   all of them, but it only runs at container creation and the
   live box was never rebuilt. They are installed in the running
   codespace (see deploy notes); demucs needs CPU torch (~700 MB)
   and is the only heavy one.
6. **Gold price is a real tool.** "طلا چنده" reached the AI, which
   said "دارم چک می‌کنم" and never delivered. Now TGJU gram-18
   (verified live: 25,785,300 تومان, 1405/09/09) with the
   Emami-coin line honestly marked unreadable — no TGJU coin
   endpoint answers (all variants HTTP 500).
7. **Currency + city input accept every form.** "Eur" failed
   after "USD" worked. Now Persian/English names, codes in any
   case, and symbols ($, €, …) all resolve; city names resolve
   case-insensitively (Karaj/karaj/KARAJ/کرج).
8. **The brain is no longer the lite model.** The default primary
   was gemini-2.5-flash, which Google retired (404) — every AI
   call fell through to lite, which is why the bot sounded dumb.
   Primary is now gemini-3.8-flash (Google's directed
   replacement), mid lane gemini-3.5-flash, lite last only; a
   dead-model guard swaps any retired primary even if an env var
   names it. Live per-model probe from the codespace is still
   owed at deploy time (the 17:00 probe found 3.5/3.8-flash
   503 "high demand" — transient, not dead).

Still open for v5: full 130-skill parity (55 missing need real
modules); live userbot login/stream smoke test with a real
account; telegram-mcp sidecar. — v5 note (2026-12-01): DONE,
see the v5 section above (118/21). CosmoX probe FAILED 2026-12-01
~17:08 — do NOT wire it: the Gemini key is valid but Google's
flash models were overloaded, kiwi is 403 from the codespace
network, and the router leaked a 502 instead of falling over.
Direct Gemini stays primary.

## v4 — what changed (and why)

v3 went live 2026-12-01 ~15:22 and the user tested it on his phone.
It worked through buttons, but free text did NOTHING — «کرج»,
«آب و هوای کرج», «می‌خوام یه فیلم تو یه گروه استریم کنی» and a
stream request with a real mkv link all died with the same bare
«یه مشکلی پیش اومد». v4 is the smart-mode release: anything typed
anywhere is understood and acted on, and every failure names its
exact cause.

1. **SMART MODE.** Free text routes to real tools BEFORE the AI:
   a bare city name answers weather; a stream intent (+ optional
   link) starts a real group stream or says exactly what is missing
   (userbot not logged in, Telethon missing…); a price question
   about a currency answers its live rate. Slash commands are never
   intercepted by the smart router.
2. **AI fallback hardened.** The old code threw on the first HTTP 500
   without trying the next key/model. Now every Flash/Lite × key lane
   is tried on ANY failure; only after all lanes are exhausted does
   the bot answer — with the specific cause in plain Persian
   (server 500, quota 429, bad key, network), never a bare error.
3. **Geocoding fixed (Karaj).** 5-step chain: Open-Meteo fa/en →
   83-city Persian→Latin alias table (کرج→Karaj) → Nominatim fa/en
   → Open-Meteo with the Latin name → Nominatim coordinates.
   Worldwide coverage: any city or village that a world geocoder
   knows resolves; a place that genuinely cannot be found says
   exactly that.
4. **Weather + currency buttons ASK.** Tapping weather asks «اسم شهر
   رو بگو»; tapping currency asks «کدوم ارز؟». Currency covers every
   currency in the world (160+ via open.er-api.com + TGJU dollar
   close; non-USD IRR prices are labelled computed cross-rates).
5. **Userbot in-chat login + tool install.** /userbot now offers
   «ورود از داخل چت» (phone → SMS code → 2FA password; credentials
   pass through RAM only, never stored/logged) and «نصب ابزارها»
   (self-healing install of Telethon/py-tgcalls via
   `scripts/install-userbot.sh`, then a fresh honest env report).
6. **Skills really run.** 84 of 139 skill files are wired through
   `skills.js` (`/skills` shows honest coverage, `/skill <نام>
   <متن>` runs one); the AI prompt only lists wired skills.
   The other 55 honestly report as missing — see SKILLS_COVERAGE.md.
7. **Self-healing.** `heal.js`: error classification (ai-500,
   ai-429, ai-auth, timeout, network, tool-missing, service-down),
   retry-with-fallback, tool repair, service failover, watchdog,
   and `diagnoseAndReport` (what broke / what was tried / what is
   needed). Live tools retry once; the install button repairs.
8. **Quota tracker verified** (incl. a NaN-poisoning bug fix in
   `quota.js` `load()`); **pptx fixed** — `python-pptx` is in the
   codespace setup script (`.devcontainer/setup-media-tools.sh`)
   and the `docs.createDoc pptx -> real file` check passes.
9. **NOT wired on purpose:** LLM.kiwi was probed 2026-12-01 and
   REJECTED as a chat/translation lane (key works, but the model
   answers Persian questions in nonsense German/English). CosmoX
   live probe is still BLOCKED — no keys in the environment (see
   COSMOX_PROBE.md); direct Gemini stays primary.

Still open for v5: CosmoX live probe (done 2026-12-01 ~17:08 —
FAILED, do not wire — see the v4.1 note above); full 130-skill
parity (55 missing need real modules); live userbot
login/stream smoke test with a real account; telegram-mcp sidecar.

## v3 — what changed (and why)

v2 went live 2026-12-01 03:08 and the user tested it himself. It worked,
but he found three real failures. v3 fixes exactly those, plus the
capability set he ordered after:

1. **No live data.** He asked «دلار چنده؟» and «آب و هوای امروز تهران»
   and got «نمی‌دونم» both times — v2 had no search tool at all.
   **Fix:** real live-data tools the router must call before answering
   (web search, Open-Meteo weather, TGJU dollar price, news) — see
   "Live data" below. A live question is never answered from model
   memory; if a tool fails, the bot says plainly what failed.
2. **Faked work.** The bot claimed a «subtitle-correction» skill,
   sent back SRT files claiming they were "corrected", but could not
   say what changed — the v2 skills index was reference-only text.
   **Fix:** the anti-fake rule, enforced in code (see below). Every
   file sent is produced by a real command and verified on disk
   before sending; the reply states what really changed, counted by
   code. A capability with no real implementation says plainly
   "this is not installed".
3. **Cluttered chat.** Every button press sent a NEW message.
   **Fix:** edit-in-place UI — every menu/button/callback edits the
   SAME message; a new message only when a step genuinely needs one
   (file delivery, long answer). Every screen has «بازگشت» (back)
   and «صفحه اصلی» (home) buttons.

On top of that, v3 adds: a headless browser tool (Playwright +
chromium-headless-shell, stealth-style, with in-chat screenshot +
step control), accounts/login flows with a per-site session store,
group-call streaming through the userbot sidecar, Office/PDF
documents, audio editing incl. Demucs vocal isolation, game + website
+ Telegram-bot building, research/medical/cinema/sports/radio/music
knowledge tools, daily tools (reminders, notes, watchers, watchlist,
Jalali dates, places, TTS, ApiTap, whois, downloads, image
generation, CSV stats), a stronger default model
(gemini-3.8-flash, 3.5-flash mid lane, lite as last fallback), and coloured buttons.
See the menu map — it lists ONLY what is really wired.

## Anti-fake rule (code-enforced, not just a prompt)

- The bot NEVER claims a task is done unless a real tool/function ran
  and returned success. Every file sent is verified on disk first
  (`work.verifyFile`: name, bytes, line count). The reply states what
  really changed (subtitle correction: blocks/defects before/after
  and changed blocks, counted by code; audio/video: new duration;
  documents: pages/rows/slides).
- `work.createReceipt()` tracks which tool ran; `finish(filePath)`
  re-verifies the file and throws when called with no file.
- v5: the rule also covers free-text AI answers
  (`work.flagUnverifiedClaims`): if the model claims a file/task
  completion («ساختم»، «ذخیره شد»…) while no tool ran that turn
  and the user asked for a file action, one honest line is appended
  saying the claim is unverified. Pure chat is untouched.
- System prompt: "Only tool results are facts. If no tool ran, the
  task did not happen. Never describe a file you did not create."
- If a capability has no real implementation, the bot says plainly
  "this is not installed" and offers nothing fake. Same verification
  on every file-producing path (GIF, images, documents, audio, video).
- v5: mock drivers (`BROWSER_DRIVER=mock`, `STREAM_MOCK`,
  `GAME_SMOKE_MOCK`, `DEMUCS_MOCK`) only take effect with
  `MINI_HERMES_TEST_MOCKS=1` also set — a stray mock var is
  ignored and logged loudly at startup, so tests can never
  silently fake verification in production.

## Menu map (exact — every button routes to a real handler)

`/start` → welcome card (collapsible «امکانات» toggle) + grid:

| Row | Buttons | Goes to |
|---|---|---|
| 1 | § راهنما و قوانین | help text + next-step buttons |
| 2 | ✦ چت و سوال | chat prompt screen |
| 3 | ◉ جست‌وجوی زنده / ▣ مرورگر | live screen (dollar/weather/news) / browser screen |
| 4 | ⚿ حساب‌ها و ورود / ❏ فایل و رسانه | accounts screen (login, sessions) / files screen |
| 5 | ✦ دانش / ▣ بازی و توسعه | knowledge screen / game+dev screen |
| 6 | ► پخش گروهی / ▤ سیستم | stream screen / system screen |
| 7 | ◉ حافظه / ◔ سهمیه | memory / quota (same as `/memory`, `/limits`) |
| 8 | ⊕ افزودن به گروه / ☏ پشتیبانی | add-group / support screens |

Section screens (each edits the same message, Back + Home on every
screen):

- **Live:** ◈ قیمت دلار (one tap), ☁ آب‌وهوا (تهران default), ✦ اخبار.
- **Browser:** ▣ باز کردن صفحه (asks for a URL), ⚿ نشست‌ها (saved logins).
- **Accounts:** ⚿ ورود (login flow), ⚿ نشست‌ها.
- **Files:** ✎ زیرنویس / ⇄ ترجمه / ❏ تبدیل فایل / GIF (factory flows),
  ▤ سندها (documents screen), ♪ صدا (audio screen),
  ⬇ دانلود ویدیو/صدا (`/download`), ✦ ساخت عکس (`/image`).
- **Knowledge:** ✦ پژوهش / ✚ پزشکی / ▣ سینما و تلویزیون / ⚽ ورزش /
  ♪ رادیو و تلویزیون / ♫ موسیقی / ◎ مکان‌یابی (`/place`) /
  ◔ تاریخ امروز (`/date`).
- **Game + dev:** ▣ بازی‌سازی / ⌘ توسعه.
- **Stream:** ► شروع پخش / ☰ صف / توقف موقت / ادامه / ■ توقف.
- **System:** وضعیت / دیسک / حافظه / محدودیت‌ها / مدل / سهمیه /
  ⏰ یادآوری (`/remind`) / ▤ فهرست تماشا (`/watchlist`) /
  ◉ دیده‌بان‌ها (`/watchers`).

The 130 reference skill files in `skills/` are NEVER listed in the
menu as if they worked. What is wired is the parity table below;
everything else is pending or impossible-here, named in the report,
not in the menu.

## Local commands

| Command | What it does | AI call? |
|---|---|---|
| `/start` | Welcome card + collapsible capabilities + button grid | no |
| `/help` | Command list (only real commands) | no |
| `/model` | Model picker with the real current model; tapping switches it (persisted per user); `/model <name>` also works | no |
| `/new` | Resets the conversation context + the current working file | no |
| `/status` | Uptime, RAM, Node, probed-live model (+ warning if only lite answers), keys configured (count only), tools present/missing, polling state, stream-daemon state, last AI diagnosis, quota block | no |
| `/disk` | Disk total/used/free, skills count, log size, memory-file size, tools | no |
| `/limits` | Codespaces quota: 120 core-hours/month, ~2h/day on 2 cores, idle auto-stop, 32 GB disk, 8 GB RAM — plus the measured run-time block (today/month used and remaining, session length, days left, daily pace) | no |
| `/memory` | Turns stored, saved summaries, facts count, memory-file size vs 256 KB cap | no |
| `/scan` | Disk scan with a live progress bar and pause/resume/stop buttons | no |
| `/clear-memory` | Asks تایید / ویرایش / لغو first, then clears your conversation memory | no |
| `/run <cmd>` | Read-only terminal (allowlist only, 15 s timeout, 4000-char cap) | no |
| `/cancel` | Stops your running task; its message is edited to لغو شد | no |
| `/secrets` | Lists only the LABELS of stored secrets (DM-only, allowlist-only) | no |
| `/secret <نام>` | Gives back the one named secret (DM-only, allowlist-only) | no |
| `/access` | Group grants list + revoke buttons (owner-only, in the group) | no |
| `/gif [متن]` | Makes a GIF from the replied-to photo/video, or waits for media | no |
| `/search <سوال>` | Live web search (DuckDuckGo HTML → Lite → Bing RSS fallback) with source + time | no |
| `/weather <شهر>` | Open-Meteo current weather (geocoding + forecast) | no |
| `/dollar` | Dollar price from TGJU (latest close + date) | no |
| `/news [موضوع]` | News via live search | no |
| `/browse <آدرس>` | Opens a page in the headless browser (screenshot + step controls) | no |
| `/login <آدرس>` | Login flow through the browser (session saved per site) | no |
| `/stream <فایل>` | Group-call streaming (group only; honest fallback when unavailable) | no |
| `/research <موضوع>` | Papers/books via OpenAlex, arXiv, PubMed, DOAJ, Gutenberg | no |
| `/drug <نام>` | Drug info via openFDA (+ medical disclaimer on every answer) | no |
| `/movie <نام>` | Film/series via TMDB (details, cast, rating, trending) | no |
| `/scores [لیگ]` | Live football scores (FotMob → SofaScore → ESPN chain) | no |
| `/radio <نام>` | Radio stations worldwide via radio-browser.info | no |
| `/music <نام>` | Artist/track/album via MusicBrainz + iTunes 30 s previews | no |
| `/doc <docx\|xlsx\|pptx\|pdf> <عنوان>` | Creates a real Office/PDF document | no |
| `/game <ژانر>` | Builds + verifies a single-file HTML5 game | no |
| `/site <نام>` | Builds + verifies a website scaffold | no |
| `/bot <نام>` | Builds + verifies a Telegram-bot scaffold | no |
| `/userbot` | Userbot sidecar status + onboarding (session present? Telethon/py-tgcalls/ffmpeg?) | no |
| `/readpage <آدرس>` | Reads a page's rendered text via the headless browser | no |
| `/config <devcontainer\|env\|workflow> <نام>` | Builds a real devcontainer.json / .env.example / ci.yml | no |
| `/arxiv <موضوع>` | arXiv preprint search | no |
| `/pubmed <موضوع>` | PubMed medical-paper search | no |
| `/download <آدرس>` | Downloads video/audio with yt-dlp (legal sources only) | no |
| `/image <موضوع>` | Generates an image (Pollinations, no key, nologo) | no |
| `/remind <دقیقه> <متن>` | One-shot reminder (1 min–7 days; fires only while the bot is awake) | no |
| `/reminders` | Lists active reminders | no |
| `/cancelremind <شناسه>` | Cancels a reminder | no |
| `/note <متن>` / `/notes` | Saves / lists per-user notes | no |
| `/watch <آدرس>` | Page watcher (30-min checks, alerts only on a real change) | no |
| `/watchers` / `/unwatch <شناسه>` | Lists / removes watchers | no |
| `/watchlist [add\|done\|del] <نام>` | Film/series watchlist (titles verified against TMDB on add) | no |
| `/date [تاریخ]` | Today (Gregorian + Jalali) or converts a date both ways | no |
| `/place <نام مکان>` | Place lookup via Nominatim (name + coordinates) | no |
| `/speak <متن>` | Reads text aloud (espeak-ng, Persian, robotic voice — said plainly) | no |
| `/apitap discover <آدرس>` | ApiTap site discovery → portable skill file (needs the CLI) | no |
| `/whois <دامنه>` | Domain info (registrar, dates, status, name servers) | no |

Every command has a test case in `test/local-test.js` proving it
answers; a command with no passing test does not ship. Commands work
in private chats directly. In groups they need a summon (mention,
reply to the bot, or the bot's name) AND the owner or a grant — see
"Group access".

Typed Persian also routes to the real tools (no `/` needed):
«دلار چنده؟» → dollar; «آب و هوای تهران» → weather; «باز کن <آدرس>»
→ browser; «وارد شو <آدرس>» → login; «مقاله/پژوهش/کتاب …» →
research; «دارو …» → drug; «فیلم/سریال …» / «ترند امروز» → movie;
«نتیجه زنده» / «جدول …» → scores; «رادیو …» → radio; «آهنگ/موزیک …»
→ music; «بازی بساز …» → game; «سایت بساز …» → site; «بات بساز …»
→ bot; «سند/ورد/اکسل/پاورپوینت بساز …» → doc; «یادآوری ۳۰ …» →
remind; «یادداشت …» → note; «دیده‌بان <آدرس>» → watch;
«واش‌لیست/فهرست تماشا …» → watchlist; «تاریخ امروز» → date;
«کجاست/آدرس …» → place; «دانلود <آدرس>» → download;
«عکس بساز/تصویر بساز …» → image; «بخوان/تلفظ کن …» → speak;
«اپی‌تپ …» → apitap; «دامنه …» → whois; «متن صفحه <آدرس>» →
readpage; «کارت نقل‌قول <متن>» → quote card; «دیوکانتنر بساز …» /
«قالب env» / «ورک‌فلو بساز …» → config; «آرکایو …» → arxiv;
«پاب‌مد …» → pubmed; «دیده‌بان قیمت <آدرس>» → price watcher.
File captions drive the file tools: «درجه‌بندی سینمایی» / «عمودی» /
«کراپ ۶۴۰ ۳۶۰» / «تغییر اندازه ۶۴۰ ۳۶۰» / «فشرده» / «واترمارک …» /
«متن روی ویدیو …» on a video; «تغییر صدا ۲» / «فید ۱ ۱» /
«تبدیل به mp3» on audio; «صدا را جدا کن» extracts the audio track.

## Live data (freshness rule)

The router fetches live data (search, browser, or a live API) for any
factual question and stamps the answer with source + fetch time —
never from model memory when a live source exists. Where a live fetch
fails, the bot says the data could be out of date and names the
failure instead of presenting stale numbers as current.

| Tool | Source | Key? | Probe status (2026-12-01, from this VM) |
|---|---|---|---|
| Web search | DuckDuckGo HTML (`html.duckduckgo.com`), Lite fallback (`lite.duckduckgo.com`) | no | WORKS (both endpoints answer; HTML once returned 0 results — parser falls back to Lite) |
| Weather | Open-Meteo geocoding + forecast | no | WORKS (Tehran 35.69439, 51.42151; sample 2026-12-01: 7.7 °C, code 61) |
| Dollar price | TGJU API `api.tgju.org/v1/market/indicator/summary-table-data/price_dollar_rl` | no | WORKS — answer reports the latest CLOSE + date (2026/11/30: close 2,950,000), never an unfetched live tick |
| News | Live search | no | Works through the search tool |
| Places | Nominatim (`nominatim.openstreetmap.org`) | no | WORKS via stub in tests; live endpoint not probed from this VM beyond the module test |

## Headless browser (Playwright + chromium-headless-shell)

- **Install:** Playwright 1.65.1 + `chromium-headless-shell` only
  (~287 MB + ~19 MB package ≈ 306 MB) — full Chromium is NOT
  installed (it would add ~414 MB). Installed by
  `.devcontainer/setup-media-tools.sh` (survives rebuild) and by
  `scripts/install-browser.sh` in an already-running codespace.
- **Stealth:** real Windows Chrome 126 user agent, webdriver flag
  removed, human-like pauses. No captcha-solving service, no
  2captcha/anti-captcha, no paid solver keys — never.
- **Hard challenge → plain report + handoff:** when a page shows a
  captcha / Turnstile / human-verification challenge the bot cannot
  pass, it screenshots it, sends it to the user and says plainly it
  cannot pass — never fakes a pass. A codespace runs on a datacentre
  IP, which captcha systems distrust, so passes are never guaranteed.
- **In-chat sessions:** when the bot browses it sends a screenshot
  as a photo + a live status line (current URL, what it just did)
  and waits: «ادامه بده» (continue) / «توقف» (stop) buttons, plus
  free-text instructions ("click X", "fill this field", "go to...").
  Each step edits the previous browser message where possible; a
  fresh photo only when the page genuinely changed. Honest note:
  Telegram cannot embed a truly interactive live browser — the
  screenshot + step-control loop is the real in-chat equivalent.
- **VM caveat (proven):** external page loads fail from THIS VM
  (egress proxy: `ERR_TUNNEL_CONNECTION_FAILED`); localhost smoke
  tests pass (title, text, click, screenshot, webdriver undefined).
  The browser launches and works; a codespace has direct internet,
  so external loads work there. Live verification must happen in
  the codespace.

## Accounts + login

- Per-site session store in the codespace (`browser-sessions.local.json`,
  chmod 600, gitignored, never committed, never sent in chat):
  cookies + storage state only — NEVER credentials.
- Login/signup flows run through the browser tool (fill forms, submit,
  handle redirects). The user supplies credentials in chat at the
  time; the bot uses them once, deletes the messages best-effort,
  and never stores, logs, or echoes them. They never reach the AI,
  the history, or the memory file.
- When a site demands something the bot cannot do — SMS/email code,
  image captcha, phone verification, payment card — the bot STOPS,
  screenshots the challenge, sends it to the user and asks for the
  code/value. It never invents a code and never claims it logged in
  when it did not.
- **Purchase gate (code-enforced):** any purchase, paid key, or
  money-spending needs the user's explicit yes in chat first
  (pending-action confirm with the exact amount/service shown).
  The bot prepares but never buys alone — it has no payment method
  of its own. The router refuses account creation for spam/abuse
  and says so plainly.
- What works: form-based login/signup where the site allows
  automation. What does not: sites that block automation or require
  human verification (see the handoff flow above).

## Model

- Default: **gemini-3.8-flash** (strongest live flash; 2.5-flash is retired by Google — see server.js DEAD_GEMINI_MODELS),
  mid lane: **gemini-3.5-flash**, fallback: **gemini-3.5-flash-lite** (last only).
  Env-configurable: `GEMINI_MODEL` / `GEMINI_MID_MODEL` / `GEMINI_FALLBACK_MODEL`.
  Key rotation kept (second key on 401/402/403/429); the fallback
  lane runs when the stronger model fails or rate-limits.
- Stronger-model reachability with the current keys was NOT probed
  from this VM (keys live in Soma's Saved Messages / Codespaces
  secrets, never here) — if it is unreachable in the codespace,
  the bot falls back to lite and says so in `/status`.

## Files & media

- **Receive:** photo, document, video, audio, voice in DM
  (allowlisted only). Immediate acknowledgement (name, type, size).
  20 MB hard limit (Telegram's) — over that, a plain Persian
  message, never silent failure.
- **Documents (real tools):** create/edit Word (.docx), Excel
  (.xlsx), PowerPoint (.pptx), PDF — plus search inside, convert
  between formats (LibreOffice headless). Python libs: python-docx,
  openpyxl, python-pptx, pypdf. Every output is verified on disk
  (exists, size, page/slide/sheet count) before sending; the reply
  states what really changed.
- **Audio:** info (ffprobe), cut, speed/pitch (atempo), mix, fade,
  convert, TTS (espeak-ng, Persian, robotic — said plainly), and
  **vocal isolation via Demucs** — see the Demucs note below.
  Every audio task verifies its output on disk (exists, duration,
  size) before sending.
- **Video:** probe, trim, crop, resize, compress, speed, join,
  extract embedded subtitles (real muxed track, never invented),
  grab frame, watermark, Persian-text burn-in, grading presets,
  vertical video, slideshow, transitions, collage, quote cards,
  yt-dlp download (legal sources only, ≤720p default).
  File messages understand instructions: «زیرنویس را جدا کن»,
  «برش ۱۰ تا ۲۰», «سرعت ۲», «قاب ۵».
- **Images:** generate via Pollinations (free, no key, nologo;
  rate-limited 1 image / 45 s per IP — 402 means wait 60 s and
  retry); Persian PNG rendering via Pillow/Raqm.
- **CSV:** send a `.csv` with caption «آمار» → real stats
  (rows, mean, median, min, max) via `chartstool.py`; «نمودار»
  → chart PNG (needs matplotlib); «پرتکرار» → top values.
- **Subtitles:** `.srt` gets a deterministic defect audit
  (numbering, overlaps, long lines, reading speed, untranslated
  lines, duplicates) — computed, never invented — with a
  «تصحیح خودکار» button that fixes numbering/overlaps and sends
  the corrected file back, and a «همگام‌سازی» flow that shifts
  all times. `srt ↔ vtt` conversion built in. Subtitle creation
  from video uses model transcription with EVEN timing, stated
  plainly as approximate — Whisper is not installed, so word-exact
  timing does not exist here.
- **GIF + inline mode:** `/gif [متن]` (photo → 3 s GIF; video →
  first 10 s). Inline `@MiniXhermes_bot <question>` (needs
  `/setinline` in BotFather, one minute, owner on his phone).
- **Cleanup:** files go to `/tmp` only, never the repo. Generated
  outputs are deleted right after sending; the working file is
  replaced when a new file arrives, or cleared by `/new`.

### Demucs (vocal isolation) — honest status

- The plain `pip install demucs` pulls the full **CUDA torch**
  (~2.5 GB of nvidia wheels) — useless on a CPU-only 2-core
  codespace and far over the disk budget. Two install attempts
  from this VM pulled CUDA wheels (first run: out of disk; retry:
  killed after 1.4 GB of downloads).
- The correct install is **CPU-only torch**: `torch==2.6.0+cpu` +
  `torchaudio==2.6.0+cpu` from `https://download.pytorch.org/whl/cpu`
  (~175 MB torch), then `pip install demucs` with the CPU index
  first so it reuses CPU torch instead of pulling the GPU build.
  **Pin fix (2026-12-01):** `torch/torchaudio==2.5.1+cpu` no longer
  exists on the CPU index (only 2.6.0+cpu and newer) — the pin was
  updated to 2.6.0+cpu in `.devcontainer/setup-media-tools.sh`.
  **Probe verdict (2026-12-01, superseded by the pin fix above):**
  `torchaudio==2.5.1+cpu` existed on the CPU index when first probed
  (verified by direct fetch) — the second probe attempt failed with
  `TORCH_EXIT:1` only because the VM's egress proxy kept breaking
  pip's index fetch (ReadTimeoutError retries), not because the
  package was absent then. The 2.5.1 builds have since been removed
  from the index, hence the 2.6.0+cpu pin. A third attempt (CPU torch +
  torchaudio, then demucs with the CPU index first) was still
  running when v3 was pushed. **Demucs is NOT verified working
  yet** — `audio.isolateVocals` refuses plainly when Demucs is
  missing ("Demucs نصب نیست"), and the mock-separator test only
  proves the verify path. The setup script installs CPU torch +
  Demucs best-effort; if it fails there, the bot keeps refusing
  plainly instead of faking separation.
- Limits: CPU separation is slow (minutes for a full song on
  2 cores); the model downloads on first use (~100 MB).

## Knowledge tools

| Area | Sources (free, no key) | Notes |
|---|---|---|
| Research | OpenAlex, Semantic Scholar, arXiv, PubMed/PMC, DOAJ, Project Gutenberg (books) | Real results with title/author/year/source/link; paywalled paper → abstract + official link, never a pirated copy (no Sci-Hub, no paywall bypass). Persian sources (SID, Magiran, Civilica) are real browser functions now (v5) — parser-tested on fixtures; live browser verification still owed in the codespace (SID gives curl a Cloudflare interstitial, Magiran 403, Civilica unreachable from this VM). |
| Medical | openFDA (labels, adverse events, recalls), PubMed/PMC, WHO (GHO API), MedlinePlus, OpenAlex | **Information only — never diagnoses, never prescribes, never adjusts a dose.** Every medical answer carries the disclaimer line. Symptoms asking "what do I have" → general info + urge seeing a doctor. WHO verified live in v5 (GHO API: Iran life expectancy 2023, 77.7 years). |
| Cinema/TV/theatre | TMDB (via the family-night proxy), IMDb/OMDb where reachable | Search, details, cast, crew, ratings, trending, genres, years; Persian explanations from real fetched data, never invented. TV search/details/schedule are real v5 functions (verified live: Breaking Bad 1396, 5 seasons, 62 episodes); TMDB gives shows, not per-episode times — said plainly. Theatre/programmes via the same search tooling; no reliable data → said plainly. |
| Sports | FotMob, SofaScore (unofficial JSON APIs), Transfermarkt (plain fetch), Varzesh3 (browser), ESPN fallback | Fallback order: FotMob/SofaScore API first, then Transfermarkt/Varzesh3, then ESPN. A failed source is named; numbers from different sources are never mixed into one line; a stale score is never presented as live. Probe status (2026-12-01, VM): FotMob API 404, SofaScore live endpoint 403 (challenge), ESPN scoreboard WORKS, Transfermarkt plain fetch WORKS (32 rows for "ronaldo"). Varzesh3 is browser-only (unreachable from this VM). **Varzesh11 / Metrica are NOT implemented** — both unreachable, no verified search URL. |
| Radio/TV | radio-browser.info (worldwide, every country), search/TMDB + official public sources for TV | Station search by name/country/genre, stream URLs, bitrate/codec; playback via stream link / group audio. Live TV playback ONLY for publicly/legally available official streams — never pirated IPTV or pay-channel restreams. No legal stream → programme details + plain "no legal stream". Per-user station lists (add/remove/favourites). |
| Music | MusicBrainz, iTunes Search (30 s previews, album art), browser/search for videos + news | Search artist/track/album, discography, track details, lyrics where a free source returns them, video lookup with links, new releases. **No pirated full audio** — full copyrighted file request → plain refusal + preview + official links. |

## Games + dev

- **Games:** single-file HTML5 games (Canvas 2D; Three.js/WebGL 3D
  via import map, Three.js 0.160.0) and multi-file projects; genre
  starters (platformer, racer, puzzle, shooter, runner,
  simulation) with real game loops, input, scoring, sound hooks.
  Every generated game is verified before the bot claims it is
  done: `node --check` + headless-browser smoke test (page loads,
  no console errors); the bot reports the real result.
- **Cross-device honesty:** the bot builds WEB games that run in
  any browser on any processor/device (phone, PC, tablet) — that is
  the real cross-device route. Native per-processor builds (ARM/x86
  binaries, APKs, console) are NOT produced; if asked, the bot
  says so plainly and offers the web version.
- **Dev:** website building (single/multi-file HTML/CSS/JS, syntax
  check + headless smoke test; deployment explained for GitHub
  Pages / Cloudflare Pages / Workers, prepared but NEVER deployed
  without an explicit yes); Telegram-bot scaffolding (Bot API, long
  polling, commands, inline keyboards as real files; BotFather
  steps explained; verified with `node --check` + local tests);
  config help (devcontainer, workflows, env templates, project
  setup checks).

## Daily tools

- **Reminders / notes / watchers** (`schedule.js`, in-process):
  reminders 1 min–7 days, notes per user, page watchers (hash
  diff, 30-min checks) and price watchers (number extraction).
  **Awake-only limit (stated in every reply that creates one):**
  the codespace has no cron and it SLEEPS — a reminder or watcher
  alert fires ONLY while the bot is awake. Watchers alert only on
  a REAL change.
- **Watchlist** (`watchlist.js`, per-user JSON): add/list/remove/
  mark-watched; titles verified against TMDB on add (if TMDB does
  not know the title, the user's own title is added anyway and the
  bot says so plainly).
- **Dates** (`dates.js`, pure JS Jalali ↔ Gregorian, Birashk/
  Borkowski algorithm, verified on 13 anchors incl.
  2026-12-01 = 1405-09-10).
- **Places** (`live.searchPlaces`, Nominatim, no key).
- **Speak** (`audio.speakText`, espeak-ng, Persian).
- **ApiTap** (skill 131): discover a site's endpoints into a
  portable skill file, replay a saved skill with plain fetch.
  Refuses plainly when the `apitap` CLI is missing.
- **Whois** (`/whois`, needs the `whois` binary from the setup script).
- **Download / image / CSV** — see "Files & media".

## Group streaming (userbot sidecar)

- Streams film/series/video (and audio) into a Telegram group's
  video/voice chat through the **userbot sidecar** (MTProto user
  account), NOT the Bot API: the userbot joins the group call as a
  participant and streams with ffmpeg. Real module
  (`stream.js` + `userbot/stream.py` daemon): start/stop/pause/
  resume/queue, status with real playback state. In-chat panel
  (edit-in-place, Stop + Back/Home).
- **Honest limits:** works only while the userbot is logged in AND
  the codespace is running; the userbot account must be a member
  of the group; quality is bounded by the 2-core CPU + upstream
  bandwidth — never smooth 1080p promised. If video streaming is
  unavailable, the bot sends the file to the group instead and
  says so plainly — never a faked stream.
- **Not verified live:** the join path is written (Telethon +
  pytgcalls 2.x) but was never verified live from this VM (no user
  session, no group call). It must be smoke-tested in the
  codespace with a logged-in userbot before any stream is promised.
  "Not logged in → plain refusal" is tested.

## Coloured buttons

Inline buttons use the Bot API 9.4 styles, consistently across the
whole menu system (main menu, sections, confirms, browser controls,
stream controls):

- `success` (green) — confirm / continue / positive actions
  (تایید, ادامه بده, resume, retry, start stream).
- `danger` (red) — stop / cancel / delete / destructive actions
  (توقف, لغو, revoke, dismiss).
- `primary` (blue) — main navigation and default actions
  (menu sections, commands, model set, edit).
- default — everything else.

**Rendering note (proven):** Telegram clients render these styles
differently — Telegram Web renders `success` as BLUE (same as
`primary`), Android renders it green. The phone is the decider for
colours. A test asserts every menu button carries the intended
style for its action type.

## Honest limits (what v5 does NOT do)

- **Live browser external loads** were never verified from this VM
  (egress proxy blocks them). The codespace has direct internet;
  verify there before promising a page read. SID / Magiran /
  Civilica / Varzesh3 / Transfermarkt-browser-fallback / signup
  all fall in this bucket — implemented + fixture-tested, live
  verification owed in the codespace.
- **FotMob / SofaScore** unverified from this VM (404 / 403).
  ESPN works. Transfermarkt plain fetch works.
- **Varzesh11 / Metrica** are not implemented at all (both
  unreachable from this VM, no verified search URL).
- **arXiv / Gutendex** returned empty responses from this VM.
  Semantic Scholar rate-limits the shared IP (429 — handled
  gracefully, falls back to OpenAlex). OpenAlex itself hit its
  shared-IP daily budget once (needs its own key or off-peak
  retry — reported honestly when it happens).
- **Demucs** not verified working yet (see above).
- **Group-call video streaming** join path not verified live
  (needs a logged-in userbot + a real group call in the codespace).
  The daemon supervisor is unit-tested only.
- **Email** is not wired — no mailbox credentials have been
  supplied. The bot cannot send/read mail until the user supplies
  them.
- **Whisper** (word-exact subtitle timing) is not installed;
  subtitle creation from video uses even timing, stated as
  approximate. Subtitle sync is a coarse silencedetect offset
  only — exact sync needs Whisper.
- **Song identification** (fingerprinting) needs an AudD-style API
  key — not supplied.
- **Stronger Gemini model** reachability with the bot's own keys
  was not probed from this VM (keys are not here); the startup
  probe runs at first boot in the codespace and `/status` shows
  the result. With the connector's key, only lite +
  3-flash-preview answered promptly on 2026-12-01 ~18:20.
- **Reminders / watchers** fire only while the bot is awake
  (codespace sleeps; no cron).
- **Telegram cannot embed a truly interactive live browser** —
  screenshot + step control is the real in-chat equivalent.
- **Native per-processor builds** (ARM/x86 binaries, APKs,
  console) are not produced — web games/sites only.

## Parity with Altare Hermes (audit 2026-12-01 + audit-fix pass)

> v5 note (2026-12-01): the dispatcher totals are now **118 wired /
> 21 missing of 139** (see `SKILLS_COVERAGE.md`, regenerated from
> `listSkills()`; `/skills` in the bot). The row table below predates
> the dispatcher; use it for row-level detail, not for the totals.

Three read-only audits by independent subagents (2026-12-01 01:50,
02:46 and 02:53 UTC) against the v3 code, plus the audit-fix pass the
same day that wired the missing `/bot` handler and the media
file-branches. Rule: a skill text file in `skills/` counts as
nothing; WIRED means a real tool function reachable from `server.js`
(command, menu callback, `handleTrigger` route, or `analyseFile`
branch) that performs the skill's core action on real data — generic
Gemini chat alone is never WIRED, and a two-part skill with one half
missing stays PENDING with the wired half named. The third audit
returned the same totals as the second (61/75/0) but disagreed on 21
rows; every disputed row was re-checked by grep against the final
code on 2026-12-01: the third audit was stale on 5 media rows (the
fix pass wired crop/resize/compress/grade/vertical/watermark/burnText
after its snapshot) and right on 16 rows, which are corrected below.

**Counts (136 skill rows, reconciled): WIRED 63 / PENDING 73 / IMPOSSIBLE-HERE 0.**
Non-skill Altare capabilities (5): **WIRED 4 / PENDING 1.**
**Overall (141 rows): WIRED 67 / PENDING 74 / IMPOSSIBLE 0.**
Tests at audit-fix time: **211/211 pass** (`node
test/local-test.js`, run 16).

**Why zero IMPOSSIBLE:** nothing in the 136 is categorically
impossible in a GitHub Codespace. The real platform limit is the
codespace sleeping after ~30 min idle: reminders, watchers and
scheduled reports only fire while the bot is awake (stated in
`schedule.js` and in every creation reply).

**Top 5 PENDING items (exact missing piece):**
1. **Router / fallback chain (non-skill)** — `ROUTER.md` states
   "not built in this change". `geminiStreamBody` calls Gemini
   directly with 2 keys + the lite model as the only fallback lane.
   No FreeLLMAPI, Groq, Requesty, Kimi, Inception, OpenRouter lane.
2. **Instagram (S) + page-monitoring (T) + engagement-reading (U)**
   — no Instagram module, API call, or handler anywhere.
3. **Unrouted media remainder** — `joinClips`, `mixAudio`,
   `slideshow`, `transitionJoin`, `collage` exist in `media.js` /
   `audio.js` but need multi-file selection flows that are not
   built; `meme-maker` has no function; animated-title fade timing
   is not exposed via caption.
4. **Cloudflare / GitHub / Supabase (H)** — `wrangler` and `gh`
   installed by the setup script, but no handler calls them (and
   `/run`'s allowlist excludes them); Supabase has no code at all.
   Install ≠ wiring.
5. **Email (AH), calendars (AD), temp-email (E)** — no mailbox or
   calendar connector and no temp-mail provider; no credentials
   have been supplied.

### The 130 Altare skills (batches A–AH)

| Skill (batch) | Status | Evidence / exact missing piece |
|---|---|---|
| film-download-prepare (A) | WIRED | `/download` → `media.downloadMedia` (yt-dlp, ffprobe-verified) |
| persian-subtitle-translation (A) | PENDING | No SRT-translate-to-file path; file text only goes to AI chat as text, no translated SRT file is returned (Audit 3; re-checked by grep — no translate-SRT function exists) |
| server-file-management (A) | WIRED | `/disk /status /scan /run` (read-only allowlist) |
| server-status (A) | WIRED | `/status /disk /limits` — real diskInfo, uptime, RAM, tools list |
| site-bot-health-checks (A) | PENDING | No health-check function; `/status` covers only this bot |
| telegram-streaming (A) | WIRED | `/stream` → `StreamController` + `userbot/stream.py`; file-send fallback; `/userbot` status command exists (audit-fix) |
| film-info-lookup (B) | WIRED | `/movie` → `knowledge.tmdbSearchMovie` (+ trending) |
| find-persian-subtitles (B) | PENDING | No Persian-subtitle source search; only embedded-track extraction and approximate make-from-video |
| link-health-check (B) | PENDING | No HEAD/status link checker; only manual `/browse` open |
| reminders-notes (B) | WIRED | `/remind /reminders /cancelremind /note /notes` → `schedule.Scheduler` |
| settings-backup (B) | PENDING | No settings backup/export/restore; only `/secrets` label list |
| video-convert-trim-compress (B) | WIRED | Trim/speed via `analyseFile`; crop/resize/compress routed too (audit-fix) |
| file-summarization (C) | WIRED | `analyseFile` text/Office/PDF → `aiAnalyseText` summarise |
| film-recommendations (C) | PENDING | No recommendation logic; `/movie` is search-only |
| scheduled-reports (C) | PENDING | No report-generation/sending job (reminders + watchers only) |
| sticker-gif-maker (C) | WIRED | `/gif` + `makeGifFlow` (ffmpeg palettegen + Pillow/Raqm). Telegram sticker/WebP creation not implemented |
| video-download-yt-dlp (C) | WIRED | `/download` → `media.downloadMedia` (yt-dlp, verified on disk) |
| watchlist (C) | WIRED | `/watchlist add/done/del/list` → `watchlist.js` + TMDB verification before add |
| domain-availability-check (D) | WIRED | `/whois` → `whois` CLI, registration fields parsed |
| extract-embedded-subtitles (D) | WIRED | Video branch → `media.extractSubtitles` (ffmpeg subtitle-stream map) |
| join-clips-speed (D) | PENDING | Speed wired; `media.joinClips` exists, 0 refs — needs a multi-file flow |
| page-watcher (D) | WIRED | `/watch /watchers /unwatch` → `schedule.addWatcher('page')`, SHA-1 diff, 30-min tick |
| persian-text-on-video (D) | WIRED | `media.burnTextVideo` via «متن روی ویدیو ...» (audit-fix, test 156-style video branch) |
| watermark (D) | WIRED | `media.watermarkVideo` via «واترمارک ...» (audit-fix) |
| temp-email-accounts (E) | PENDING | No temp-mail provider/API/handler |
| web-extraction-scraper (E) | WIRED | `/readpage` + «متن صفحه <آدرس>» → `browse.openPage` text (audit-fix, test 148) |
| media-editing (F) | WIRED | ffmpeg ops via `analyseFile` (trim/speed/frame/subs/GIF/audio cut/speed/vocals/pitch/fade/convert; grade/vertical/crop/resize/compress/watermark/text routed in audit-fix) |
| animated-persian-titles (G) | PENDING | `burnTextVideo` + fade logic exist, but fade timing is not exposed via caption; static text is wired |
| cinematic-color-grading (G) | WIRED | `media.gradeVideo` (vintage/bw/cinematic/warm/cold) via «درجه‌بندی ...» (audit-fix, test 156) |
| collage-quote-cards (G) | PENDING | `quoteCard` wired via «کارت نقل‌قول ...» (audit-fix, test 155); `collage` still 0 refs — needs multi-image flow |
| meme-maker (G) | PENDING | No meme function; closest (`quoteCard`, GIF text) is adjacent, not a meme maker |
| photo-slideshow-music (G) | PENDING | `media.slideshow` exists, 0 refs — needs multi-image flow |
| transitions-intro-outro (G) | PENDING | `media.transitionJoin` exists, 0 refs — needs two clips |
| vertical-video-blurred-bg (G) | WIRED | `media.verticalVideo` via «عمودی» (audit-fix) |
| cloudflare (H) | PENDING | `wrangler` installed; no handler calls it or any CF API; `/run` allowlist excludes it |
| github (H) | PENDING | `gh` installed; `dev.buildGithubWorkflow` now reachable via `/config workflow` (audit-fix) but no repo handler |
| supabase (H) | PENDING | No Supabase client, key, or code anywhere |
| excel-spreadsheets (I) | WIRED | `/doc xlsx` → `docs.createDoc`; search/edit via `docstool.py` |
| powerpoint-presentations (I) | WIRED | `/doc pptx` → `docs.createDoc`; `docstool.py` pptx create/edit |
| word-documents (I) | WIRED | `/doc docx` → `docs.createDoc`; `docstool.py` docx create/edit/search |
| transient-secrets (J) | PENDING | `/secret` stores persistent retrievable secrets; no one-time / burn-after-read transient path (Audit 3) |
| bot-presentation (K) | WIRED | Welcome card, `panelScreen` edit-in-place menus, model picker, confirm/edit/cancel cards |
| build-apps-bots-scripts (L) | WIRED | `/site` + `/game` + `/bot` (audit-fix: handler defined, test 146) + `/config` (devcontainer/env/workflow, tests 149–150) + `/site چندفایلی` (test 151) |
| data-analysis-charts (L) | WIRED | CSV branch in `analyseFile` → `chartstool.py` stats/top/chart (matplotlib PNG, verified) |
| deep-research-sources (L) | WIRED | `/research` → `knowledge.searchPapers` (OpenAlex primary, Semantic Scholar fallback); `/arxiv` + `/pubmed` reachable too (audit-fix, tests 153–154). NOTE: `searchDoaj/searchBooks` still 0 refs |
| file-memory (L) | WIRED | 30-turn RAM contexts per `${chatId}:${userId}` + `memory.local.json` facts/summaries (256 KB cap) + `/memory` |
| morning-briefing (L) | PENDING | No briefing generator or scheduled briefing job |
| server-rebuild-backup (L) | PENDING | No rebuild/backup handler; `/run` is read-only allowlist only |
| server-security-guard (L) | WIRED | Allowlist + per-group grants/scopes + `NEVER_GRANTABLE_WORDS` + owner-only gates + `/access` (Audit 3) |
| study-buddy-arshad (L) | PENDING | No study/exam-prep tool; generic AI chat only |
| reverse-api-engineer (M) | WIRED | `/apitap discover/replay` → `apitap.js` (ApiTap CLI); refuses plainly if CLI absent |
| render-screenshots (N) | WIRED | `/browse` session → Playwright screenshot sent as photo; Playwright-gated |
| draft-first-workflow (O) | PENDING | No draft-preview step for generated content; approval cards exist only for confirm/clear-memory/purchase (Audit 3; grep: no "draft" in server.js) |
| audio-files (P) | WIRED | Audio branch → `audioInfo/cutAudio/speedAudio/isolateVocals/pitchAudio/fadeAudio/convertAudio` (last three audit-fix, tests 157 + module checks) |
| thumbnails (Q) | PENDING | Only `media.grabFrame` (raw frame grab) is wired; no designed-thumbnail builder (Audit 3) |
| youtube (R) | WIRED | `/download` → yt-dlp (YouTube supported). NOTE: `media.ytdlpInfo` exists, 0 refs |
| instagram (S) | PENDING | No Instagram module, API call, or handler |
| instagram-page-monitoring (T) | PENDING | No IG monitor; generic page watcher is URL-hash only, not IG-specific |
| instagram-engagement-reading (U) | PENDING | No IG engagement reading function |
| account-creation (V) | PENDING | No signup/account-creation flow; `browse.loginWith` covers login only; bulk/spam creation explicitly refused |
| other-social (W) | PENDING | No other-social module/handler |
| pinterest (W) | PENDING | No Pinterest module/handler |
| soundcloud (W) | PENDING | No SoundCloud module; only incidental yt-dlp support via generic `/download` |
| spotify (W) | PENDING | No Spotify API; music is iTunes/MusicBrainz metadata + 30s previews only |
| tiktok (W) | PENDING | No TikTok module/handler |
| x-twitter (W) | PENDING | No X/Twitter module/handler |
| telegram-bot-creation (X) | WIRED | `/bot` → `handleBotCommand` defined + `dev.buildBotScaffold` + `verifyBotScaffold` (audit-fix: was a ReferenceError, test 146) |
| telegram-channel-group-management (X) | PENDING | No channel/group management (no posting, member or admin functions); only group access grants + `/access` list |
| telegram-messaging (X) | PENDING | No user-triggerable send-to-contact command; the bot only replies in-chat (Audit 3) |
| telegram-public (X) | PENDING | No public-channel/group search or public Telegram lookup |
| telegram-search-awareness (X) | PENDING | No Telegram (MTProto) search; only web search via `live.searchWeb` |
| telegram-streaming-userbot (X) | WIRED | Control plane + sidecar exist; `/userbot` status + onboarding command (audit-fix, test 147). Caveats: full in-chat login flow (api_id/api_hash + phone code) still pending; the join path is still unverified live — smoke-test in the codespace before promising a stream |
| credential-setup (Y) | WIRED | Secrets store + login flow credentials-used-at-time, never stored |
| cinema-news-box-office-trailers (Z) | PENDING | TMDB search/trending wired, but no box-office figures, cinema news, or trailer fetching |
| film-apps-sites-bots (Z) | WIRED | `/site` + `/bot` + `/game` build real sites/bots (Audit 3); no film-specific directory, but building is the skill |
| film-download-and-stream (Z) | WIRED | `/download` (yt-dlp) + `/stream` control plane |
| film-knowledge-search (Z) | WIRED | `/movie` → `knowledge.tmdbSearchMovie` + trending. NOTE: `tmdbDetails` exists, 0 refs |
| film-subtitles (Z) | WIRED | SRT audit/fix/sync, embedded extraction, make-from-video (timing explicitly approximate) |
| film-taste-memory (Z) | PENDING | No taste-profile/recommendation memory; `persistentMemory` facts are generic only |
| new-releases-episode-tracking (Z) | PENDING | No release/episode tracker or alerts; watchlist is manual-add only |
| live-scores-fixtures (AA) | WIRED | `/scores` → `knowledge.liveScores` (FotMob → SofaScore → ESPN chain, failed sources named) |
| match-player-analysis (AA) | PENDING | No player/match analysis function; `liveScores` returns scores only |
| sports-conversion-tools (AA) | PENDING | No sports conversion tool |
| sports-knowledge (AA) | PENDING | No sports knowledge base; live scores + generic chat only |
| sports-recognition (AA) | PENDING | No sports image/recognition function |
| sports-reminders-alerts (AA) | PENDING | No fixture-linked sports alerts; only generic `/remind` |
| sports-setup (AA) | PENDING | No sports setup/config function |
| sports-transfer-news (AA) | WIRED | `/news` → `live.searchNews` answers transfer-news queries with real fetched results, source + time stamped (Audit 3) |
| 3d-heavy-games (AB) | PENDING | Only a minimal Three.js starter scene in `games.buildGame`; no heavy-3D pipeline |
| game-audio-tools (AB) | PENDING | `audio.js` exists but no game-audio integration/route from `games.js` |
| game-coding (AB) | WIRED | `/game` → `games.buildGame` + `verifyGame` (node --check + browser smoke test) |
| game-dev-docs-cloning (AB) | PENDING | No docs-cloning function |
| game-dialogue-items-content (AB) | PENDING | Game templates have no dialogue/items/content system (score + HUD only) |
| game-engines (AB) | PENDING | No engine support (Unity/Godot); HTML5 Canvas/Three.js templates only |
| game-graphics-tools (AB) | PENDING | No game-graphics tool; media image tools not routed to games |
| game-knowledge (AB) | PENDING | No game knowledge base; generic chat only |
| run-optimize-games (AB) | PENDING | Smoke test exists (page load, console errors) but no optimisation (minify/perf) function |
| audio-news (AC) | PENDING | No spoken-news pipeline; `/speak` TTS exists but is not wired to news |
| news-all-fields (AC) | WIRED | `/news` + `handleLiveNews` → `live.searchNews` (DuckDuckGo, source + Tehran time stamped) |
| news-analysis (AC) | WIRED | `live.searchNews` fetch + model analysis of the fetched results in chat (Audit 3); analysis is grounded in real tool output, not memory |
| news-gathering-sources (AC) | WIRED | `/news` → `live.searchNews` (DuckDuckGo aggregates many outlets); no separate multi-source module (Audit 3) |
| news-understanding-topics (AC) | WIRED | `live.searchNews` fetch + model topic explanation of the fetched results in chat (Audit 3) |
| news-updates-sources (AC) | PENDING | No news-update push/alerts; watchers are page-hash only |
| visual-video-news (AC) | PENDING | No visual/video news function |
| calendars (AD) | PENDING | No calendar integration (Google Calendar etc.); `dates.js` conversion only |
| occasions-events (AD) | PENDING | No occasion/event tool; generic `/remind` only |
| time-timezones (AD) | PENDING | Only Jalali/Gregorian conversion + Tehran clock; no general timezone converter (Audit 3) |
| weather-analysis-forecast (AD) | PENDING | `live.getWeather` returns current conditions only; no forecast/analysis call |
| weather-data (AD) | WIRED | `/weather` → `live.getWeather` (Open-Meteo geocoding + current) |
| telegram-bot-building (AE) | WIRED | Same as X: `/bot` → `handleBotCommand` defined + verified scaffold (audit-fix, test 146) |
| website-analysis (AF) | WIRED | `/readpage` returns real page text the user can then discuss in chat (audit-fix, test 148); `/browse` alone gives screenshot/status only |
| website-building (AF) | WIRED | `/site` → `dev.buildSite` + `verifySite`; multi-file site via `/site چندفایلی` (audit-fix, test 151). NOTE: `buildMultiFileSite` smoke test runs on index.html |
| website-design (AF) | PENDING | Fixed landing/blog templates only; no design tool or custom design path |
| website-editing-maintenance (AF) | PENDING | No site edit/maintenance handler (`docs.editDoc` is Office files only) |
| website-extraction (AF) | WIRED | `/readpage` + «متن صفحه <آدرس>» → `browse.openPage` text (audit-fix, test 148) |
| website-launch-hosting (AF) | PENDING | No deploy/launch; wrangler installed but no handler; deploy explicitly never executed without explicit yes |
| buying-assistance (AG) | PENDING | Purchase gate only prepares (no payment execution); no product search/buying tool |
| price-tracking-analysis (AG) | WIRED | `/watch قیمت <آدرس>` → `schedule.addWatcher('price')`, number-diff alerts (audit-fix, test 152); page watchers were already wired |
| product-checking-reviews (AG) | WIRED | `/search` → `live.searchWeb` finds real reviews with links (Audit 3) |
| product-search-lists (AG) | WIRED | `/search` → `live.searchWeb` (Audit 3) |
| selling-listing-design (AG) | PENDING | No listing-design tool |
| shopping-site-extraction (AG) | WIRED | `/readpage` + `/browse` → `browse.openPage` returns real page text (Audit 3); not shopping-specific, but extraction works |
| cooking (AH) | PENDING | No cooking tool; generic chat only |
| email (AH) | PENDING | No Gmail/email connector in `server.js`; no send/read |
| finance-currency (AH) | WIRED | `/dollar` → `live.getDollarPrice` (TGJU latest close + date). Broader finance analysis not implemented |
| language-learning (AH) | PENDING | No language-learning tool; generic chat/translation only |
| maps-places (AH) | WIRED | `/place` → `live.searchPlaces` (Nominatim). Routing/directions explicitly NOT wired |
| security-passwords (AH) | PENDING | No password manager/generator; secrets store is API keys, not passwords |
| song-identification-music (AH) | PENDING | No song-ID/fingerprinting; iTunes/MusicBrainz metadata + 30s previews only |
| travel (AH) | PENDING | No travel tool (flights/hotels); generic chat only |

### ApiTap (skill 131) + 5 Batch AI subtitle skills

| Skill | Status | Evidence / exact missing piece |
|---|---|---|
| apitap (131) | WIRED | `/apitap discover/replay` → `apitap.js`; refuses plainly if CLI absent; `@apitap/core` installed by setup script (tolerates failure) |
| subtitle-correction (Batch AI) | WIRED | `fixSrtFile` — audit before/after, `countChangedBlocks`, `verifyFile` before send; `file:fix` button |
| subtitle-creation (Batch AI) | WIRED | `makeSubtitlesFromVideo` — audio extract → model transcription → SRT. Caveat: even timing, explicitly approximate; Whisper not installed |
| subtitle-formats-styling (Batch AI) | PENDING | srt↔vtt conversion wired in `convertFile`, but no ASS/style editing path (Audit 3); formats half done, styling half missing |
| subtitle-quality-audit (Batch AI) | WIRED | `auditSrt` — numbering, timing, overlap, line length, CPS, untranslated, duplicate |
| subtitle-sync-timing (Batch AI) | WIRED | `syncSrtFile / applySrtShift` — ±seconds shift via `awaitingSync` |

### 5 non-skill Altare capabilities

| Capability | Status | Evidence |
|---|---|---|
| Router / fallback chain (Gemini primary + fallback lanes) | PENDING | `ROUTER.md`: "not built in this change". `geminiStreamBody` = Gemini direct, 2 keys, lite model as sole fallback lane. No FreeLLMAPI, Groq, Requesty, Kimi, Inception, OpenRouter, AMD, Packet.ai, LLM7 or any other lane. CosmoX stays queued behind direct Gemini, never primary |
| Per-speaker memory | WIRED | 30-turn RAM contexts keyed `${chatId}:${userId}`, never mixed; `persistentMemory` facts/summaries per speaker; per-chat `groupContext` (last 6 messages) |
| Live Thinking / progress updates | WIRED | `aiStreamAnswer` phases + `sendChatAction` + throttled plain edits + final HTML edit; task control bar (pause/resume/stop) with real cancellation; `/scan` progress panel |
| /model picker | WIRED | `/model` + `model:set:` callbacks, per-user persisted model; only 3 Gemini models offered (flash 2.5 / lite / 2.0) |
| Accuracy rule (never invent numbers) | WIRED | `SYSTEM_PROMPT` hard rule + `liveFactsText()` real numbers in every AI call + `work.createReceipt/verifyFile` (no completion without a verified tool run) + honest refusals for missing tools; SRT fix counts real diffs |

### Footnotes

- Three extra draft files exist in `skill-drafts/` and `mini-hermes/skills/` but are **not** in the 130-skill progress list: `film-poster` (PENDING — TMDB `poster_path` is returned by `tmdbSearchMovie`, but no poster-composition function exists), `pollinations-image-generation` (WIRED — `/image` → `media.generateImage`, Pollinations, verified bytes), `translation-general` (WIRED via model chat on sent text/files; no dedicated translation API).
- Install-gated WIRED items (work only after a successful setup-script run): vocal isolation (Demucs/torch, `audio.isolateVocals` refuses plainly if absent), `/apitap` (`@apitap/core`), group-call video (py-tgcalls; audio/file fallback exists), browser tools (Playwright + headless-shell, also installable via `scripts/install-browser.sh`).
- **Audit-fix pass (2026-12-01, after the audit):** defined the missing `handleBotCommand` (was a runtime ReferenceError on `/bot` and «بات بساز»); added `/userbot` status + onboarding, `/readpage` (+ «متن صفحه»), `/config` (devcontainer/env/workflow), `/arxiv`, `/pubmed`, `/site چندفایلی`, `/watch قیمت`; wired `gradeVideo/verticalVideo/cropVideo/resizeVideo/compressVideo/watermarkVideo/burnTextVideo/pitchAudio/fadeAudio/convertAudio/quoteCard` to real routes; narrowed the `convertFile` audio-extract trigger (bare `/صدا/` hijacked «تغییر صدا ۲» — pitch never ran; now only explicit extraction asks trigger it, test 158). Suite after the pass: **211/211**.
- The audit's `188/188 tests pass` line was written before this pass; the suite is now 211 checks, all passing (run 16, `/tmp/v3-test-run16.log`).

## Codespaces quota — measured run time, not GitHub's quota

`/limits`, `/status` and the «◔ سهمیه» button on the `/start` menu
show the same quota block (today used/remaining, this month
used/remaining, current session length, days left in the month, and a
suggested daily pace = monthly remaining / days left), plus a warning
line when the daily remaining drops under 15 minutes or the monthly
remaining under 5 hours.

Plain truth about these numbers: they are the bot's OWN measured run
time (`quota.js`, minutes the bot process was alive, bucketed by
calendar day and month in the Asia/Tehran timezone). The bot cannot
read GitHub's remaining free quota from inside the codespace — no
token with that scope exists — so if the codespace was used for other
work, the real remaining quota is LOWER than what the bot shows. The
same disclaimer is printed in the quota block itself.

How it works: on startup the bot opens a session; every 60 seconds a
heartbeat persists the elapsed minutes into `usage.json` (minute
counters only, no secrets, gitignored — losing the file just restarts
the counters from zero); the session is also flushed on SIGTERM /
SIGINT. Budgets come from env: `CODESPACE_MONTHLY_HOURS` (default
60) and `CODESPACE_DAILY_HOURS` (default 2) — 60 h on 2 cores is the
same 120 core-hours the static limits block quotes.

## Trigger rules

- **Private chats.** Every message is answered, no reply needed. A
  file received in DM becomes that user's current working file: the
  next message with a file-task keyword (زیرنویس، ترجمه، تصحیح،
  تبدیل، گیف، خلاصه، ...) applies to it even as a separate message.
- **Groups: owner-only by default.** The bot answers and runs tasks
  for ONE person — the owner (`OWNER_ID`, default first entry of
  `ALLOWED_USERS`, `1055945969`). Not for other group members, not
  even for the other two allowlisted people — unless the owner gave
  them a grant (see "Group access").
- **Only the three Hermes people can use it.** Anyone else is ignored.
  The list is `ALLOWED_USERS` (comma-separated Telegram user ids,
  default `1055945969,8526474500,6991567015`).
- In a group it responds ONLY when summoned, and only by people with
  access:
  1. the message **mentions the bot** (`@username` in the text or caption), or
  2. the message is a **reply to one of the bot's own messages** (or to
     an inline message carrying the `[minihermes]` marker), or
  3. the message calls the bot's **name as a standalone token** —
     «هرمس», «مینی هرمس», «مینی» (word boundaries; «مینیمال» does
     not trigger).
  Anyone else mentioning the name gets complete silence. When
  summoned, the bot first reads the topic: recent group messages and
  the replied-to message go into its context. A name-call with no
  clear question gets a short «بفرما، موضوع چیه؟», not a ramble.
- Everything else is ignored: plain group chatter, mentions of other users,
  messages from other bots, messages with no text, duplicate updates.
- Channels are ignored.
- Memory is high, not infinite: the last 30 turns per speaker in
  RAM, plus `memory.local.json` (256 KB cap, gitignored) for facts
  and summaries of older turns. Speakers' threads are never mixed.

## Group access

- **Default: owner-only** (see above).
- **Limited grants, owner-given only:** in a group the owner replies
  to someone's message saying «مینی هرمس بهش دسترسی بده» + the task
  (e.g. «فقط ترجمه» / «فقط دانلود زیرنویس»). The bot verifies the
  speaker IS the owner, takes the target from the replied-to
  message's author and the scope from the owner's words, stores the
  grant per group + user + scope in the persistent memory file, and
  confirms in the group with the exact scope.
- **Granted users** may use the bot in THAT group ONLY for the
  granted task(s). Anything else gets a short polite refusal.
- **Never grantable:** secrets, `/secrets`, `/secret`, settings,
  userbot, terminal/run, disk/status, memory management, admin,
  grants themselves. If the owner tries, the bot refuses and says
  that task stays owner-only.
- **Limits + revoke:** every grant is scope-limited AND time-limited
  (default 24 hours unless the owner names a duration). The owner
  revokes by replying «دسترسی رو بگیر» / «لغو دسترسی» to that
  person's message, or with `/access` in the group (owner-only,
  lists grants + revoke buttons). Expired grants stop working on
  their own; the bot says so if the person tries again.
- **DM behaviour is unchanged:** all three allowlisted people keep
  full DM access.

## Formatting + symbols

- **parse_mode HTML** (never MarkdownV2): `<b>` titles/key labels,
  `<i>` asides, `<code>` numbers/commands/paths, `<u>` sparingly,
  `<s>` struck-out old values. One ruleset, in the UI-text section
  at the top of `server.js`.
- **Escape dynamic text:** any user text, AI text, filename or
  number inserted into an HTML message has `& < >` escaped first,
  or Telegram rejects the whole message.
- **Streaming + formatting:** answers stream as plain text (no
  parse_mode on interim edits); the full HTML is applied only on
  the final edit. On any edit failure the bot falls back to the
  plain-text version — a broken mid-stream tag never leaves a
  message uneditable.
- **Symbols, not emoji (user rule 2026-12-01 02:27):** everything
  the bot's CODE writes (buttons, menus, welcome card, status /
  progress, confirms, command answers, errors, file acks) uses TEXT
  symbols from `SYMBOLS.md` only — zero emoji (verified by grep:
  no emoji codepoints in `server.js`). **Exception — chat mode:**
  the AI's free-form conversational answers may use emoji naturally;
  the model output is never stripped. The boundary is: code-written
  UI = symbols; model-written chat = emoji allowed.
- **Button colours:** Bot API 9.4 inline button styles — `success`
  (confirm/continue), `danger` (stop/cancel/delete), `primary`
  (navigation/default). See "Coloured buttons" above. Clients
  render them differently (Web shows `success` as blue, Android as
  green) — the phone is the decider.

## Secrets — what the bot does, and the residual risk

The bot ACCEPTS tokens/passwords/secrets the owner sends it and GIVES
a stored one back — only in a private chat, only to an allowlisted
user, only the one secret they named. It never objects or lectures
when the owner sends one. Values are stored in `secrets.local.json`
(`chmod 600`, gitignored, never committed), never echoed in
confirmations (label only), never in logs, never in the memory file.
`/secrets` lists labels only, never values. In groups secrets are
never accepted or handled — the reply is plainly «DM-only».

**Residual risk, honestly:** anything sent in a Telegram chat stays
in that chat's history. The bot stores what it is given; it cannot
erase the chat history. The safest route is still Soma's Saved
Messages.

## Streaming

On trigger it sends a live status message at once («✦ در حال
پردازش...» + phase lines + elapsed seconds + Stop button), then edits
that same message as the AI streams in (throttled to about one edit
per second, plain text while streaming), and finishes with one final
edit holding the complete answer — HTML-formatted, with the
quick-action buttons (خلاصه کن / ترجمه کن / ایده بده). If streaming
fails, it falls back to a single edit. On any error the message is
edited to a short honest Persian line with a «تلاش دوباره» button —
it is never left stuck, and never left saying «typing...» after the
bot went silent. Quota/auth errors name the problem AND the
alternative (second key, wait for reset, fresh key from Soma's Saved
Messages).

## Run it on demand in a GitHub Codespace

The bot is only alive while its codespace runs. Start it when you need it,
stop it when you are done — the free quota only burns while it runs.

### 1. One-time setup

1. Create the bot with [@BotFather](https://t.me/BotFather) and copy its token.
2. Get a Gemini API key.
3. In this repo: **Settings → Secrets and variables → Codespaces →
   New repository secret**, and add:
   - `TELEGRAM_BOT_TOKEN` — the BotFather token
   - `GEMINI_API_KEY` — the Gemini key
   - `GEMINI_API_KEY_2` — optional second Gemini key (rotated to on
     401/402/403/429)
4. Add the bot to a group (optional — it also answers in private chats).

### 2. Start / stop

- **Start:** open <https://github.com/codespaces>, find the
  `mini-hermes` codespace and press **Start** — or just tell Silco
  "روشنش کن". The bot is alive about **1–2 minutes** after starting
  (the `.devcontainer` auto-starts `node server.js`; the log is in
  `mini-hermes.log` inside the codespace).
- **Stop:** press **Stop** on the same page, or tell Silco "خاموشش کن".

The bot cannot turn itself on: while the codespace is stopped it hears
nothing, so the start always comes from you (or from Silco when you ask).

### 3. Quota math (GitHub Free)

- Free Codespaces allowance: **120 core-hours/month** — on the default
  2-core machine that is **60 hours/month, about 2 hours a day** if used
  daily. Unused hours do not roll over to next month.
- A codespace **stops by itself after 30 minutes idle** by default
  (settable up to 240 minutes in GitHub Settings → Codespaces →
  "Default idle timeout"). The bot polling in the background does not
  count as activity — if nobody uses the VS Code terminal for a while,
  it stops and the bot goes quiet.
- No card is on file, so there is no surprise bill: when the quota is
  spent, the codespace simply cannot start until next month.

## Environment variables

| Variable | Required | What it is |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | yes | Bot token from @BotFather |
| `GEMINI_API_KEY` | yes | Gemini API key |
| `GEMINI_API_KEY_2` | no | Second Gemini key; rotated to on 401/402/403/429 |
| `TELEGRAM_BOT_USERNAME` | no* | Bot username without `@` (learned via `getMe` if unset) |
| `TELEGRAM_BOT_ID` | no* | Bot numeric id (learned via `getMe` if unset) |
| `GEMINI_MODEL` | no | Default model, `gemini-3.8-flash` |
| `GEMINI_FALLBACK_MODEL` | no | Fallback model, `gemini-3.5-flash-lite` |
| `TELEGRAM_POLL_TIMEOUT` | no | Long-poll wait in seconds, default `30` |
| `LIVE_DDG_BASE` / `LIVE_DDG_LITE_BASE` | no | Search base URLs (tests point them at the stub) |
| `LIVE_GEOCODING_BASE` / `LIVE_OPENMETEO_BASE` / `LIVE_TGJU_BASE` / `LIVE_NOMINATIM_BASE` | no | Live-data base URLs (same) |
| `KNOW_*_BASE` | no | Knowledge-source base URLs (OpenAlex, arXiv, PubMed, MedlinePlus, TMDB, openFDA, FotMob, SofaScore, ESPN, radio-browser, MusicBrainz, iTunes) |
| `MEDIA_IMAGE_BASE` | no | Image-generation base URL (default Pollinations) |
| `BROWSER_DRIVER` | no | `mock` in tests; unset = real Playwright |
| `STREAM_MOCK` | no | `1` in tests; unset = real userbot sidecar |
| `DEMUCS_MOCK` | no | `1` in tests; unset = real Demucs |

\* Set at least one of `TELEGRAM_BOT_USERNAME` / `TELEGRAM_BOT_ID` if the
codespace cannot reach Telegram at startup; otherwise `getMe` fills them
in on boot.

No secret is ever written into any file. There is no `.env` with real
values — only `.env.example` with empty placeholders.

## Local test

No real Telegram or Gemini calls — everything is stubbed:

```sh
node test/local-test.js
```

It starts a fake Telegram/Gemini server, runs `server.js` against it,
feeds fake updates through `getUpdates`, and checks the startup
(webhook cleared, model probe, polling, offset advancing), trigger rules, streaming
edits, edit-in-place callbacks, live tools (mocked), browser sessions
(mocked), login flows, stream controls, the error path, and the v3
module checks (real ffmpeg/soffice/doc libs where present, mocked
fetch/browser/Demucs elsewhere). Exit code 0 means all checks passed
(219 checks in v5).

```sh
node --check server.js
node --check test/local-test.js
```

## Files

- `server.js` — the whole bot: long-polling loop, trigger rules,
  per-speaker memory, Gemini streaming, live status + edits, files,
  GIF, inline mode, group access, v3 tools + menus. v5: startup
  model probe (strongest live model as primary), 45 s first-byte
  timeout per AI lane, 6 h re-probe, stream-daemon supervisor.
- `quota.js` — Codespaces run-time tracker (measured minutes, Tehran tz).
- `live.js` — search / news / weather / dollar / places (live data).
  v5: Bing RSS fallback when DuckDuckGo is bot-blocked.
- `knowledge.js` — research / medical / cinema / sports / radio / music.
  v5: WHO via GHO API, TMDB TV, Transfermarkt, SID / Magiran /
  Civilica / Varzesh3 via browser.
- `browse.js` — headless browser (Playwright), sessions, login flows.
  v5: `signupWith` (same challenge-stop rules as login).
- `docs.js` + `docstool.py` — Office + PDF create/edit/search/convert.
- `stream.js` + `userbot/stream.py` — group-call streaming control plane + sidecar daemon.
- `games.js` — game templates + verification.
- `audio.js` — audio editing (ffmpeg/sox/Demucs) + TTS.
- `dev.js` — website + Telegram-bot scaffolding.
- `media.js` — video/image tools (ffmpeg, yt-dlp, Pollinations).
  v5: `makeGif`, `sliceImage`.
- `schedule.js` — reminders / notes / watchers.
- `watchlist.js` — per-user watchlist store.
- `dates.js` — Jalali ↔ Gregorian conversion.
- `chartstool.py` — CSV stats / top / charts.
- `apitap.js` — ApiTap discover / replay (skill 131).
- `work.js` — anti-fake: work receipts + file verification.
  v5: `flagUnverifiedClaims` for free-text AI answers.
- `skills.js` — v6.2 skill dispatcher (140 wired / 0 missing).
- `ai.js` — v5 standalone AI text helper for skills (env keys,
  same model lanes, 45 s timeout).
- `telegram.js` — v5 standalone Bot API client for skills.
- `subtitles.js` — v5 SRT/VTT/ASS parse/convert/audit/shift + sync.
- `secrets.js` — v5 one-time secrets store + password generator.
- `memstore.js` — v5 memory-store helpers for skills.
- `calendar.js` — v5 dated events + Iranian occasions.
- `sports.js` — v5 follow store + unit/time conversions.
- `wiki.js` — v5 Wikipedia lookup for skills.
- `tempmail.js` — v5 GuerrillaMail temp addresses (rate-limited).
- `backup.js` — v5 tar backup + update check for skills.
- `mocks.js` — v5 mock gate (mocks need `MINI_HERMES_TEST_MOCKS=1`).
- `currency.js` — live FX for every currency (TGJU dollar × er-api).
- `SYMBOLS.md` — the non-emoji symbol palette + one-symbol-per-section
  mapping. The bot UI uses only these.
- `BOT_REFERENCES.md` — what was actually verified about the
  reference bots (Xscape/Vega), and what came from the user's phone
  screenshots. Nothing invented.
- `ROUTER.md` — the FreeLLMAPI-style fallback-chain design (not built;
  CosmoX is queued as the router layer for a later pass, behind direct
  Gemini — never primary).
- `DISK_BUDGET.md` — disk budget for all tools (see below).
- `.devcontainer/devcontainer.json` — Node 20 image; auto-starts
  `node server.js` when the codespace starts; `setup-media-tools.sh`
  installs every tool v3 needs (browser, media, docs, LibreOffice,
  yt-dlp, Demucs CPU torch, ApiTap, Telethon/py-tgcalls, wrangler, gh).
- `scripts/install-browser.sh` — manual browser install for an
  already-running codespace.
- `scripts/install-all-tools.sh` — v5: install any missing tool in an
  already-running codespace. Checks every tool first; runs the setup
  script only if something is missing, then prints a per-tool table.
  Run it in the codespace terminal after a pull, then restart the bot.
- `scripts/gen-skills-coverage.js` — v5: regenerates
  `SKILLS_COVERAGE.md` from `listSkills()` (run after any map change).
- `Dockerfile` — `node:20-alpine`, for running the same file in any
  container host (no port is exposed: polling needs no inbound HTTP).
- `.env.example` — empty placeholders only.
- `test/local-test.js` — offline test with stubbed Telegram + Gemini.
