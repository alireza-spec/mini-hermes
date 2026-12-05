# Mini-Hermes API inventory — v6.4 (2026-12-02)

Code-only pass, box OFF, no push. Every external API the bot touches
(or needs and does not have), per section. Status codes:

- **wired** — a real client exists and is dispatched from `skills.js`
  (or `server.js` for the core lanes).
- **pending** — client exists, key/account missing; the call refuses
  plainly naming the env var (never a fake result).
- **blocked** — no working API: probed dead, geo-blocked, quota-dead,
  or the shape could not be verified from this VM. Needs a live
  re-probe from the codespace (or a key) before any claim.
- **record-only** — another worker owns the module; listed here for
  reconcile time, NOT edited in this pass.

No keys appear in this file. Keys live only in env / Codespaces
secrets. No demo/shared key from the web is used anywhere.

---

## 0. Approval gate — cross-cutting rule (user order 2026-12-02 00:20)

> «بدون هیچ محدودیتی، ولی با اجازه و تایید خودش» — without ANY
> limitation, but with his own permission and his own confirmation.

The gate does **not** limit which API may be used. It sequences
**writes** behind his tap:

| Call kind | Gate |
|---|---|
| **READ** — fetch, search, lookup, price check, status, translate, chat answer | **No approval.** Reads run freely. |
| **WRITE** — create / change / delete / send-to-a-third-party / publish / deploy / pay / trade / start a stream | **Approval-gated.** The bot proposes first with a **تایید / لغو** card and runs the write **only on his tap**. One approval is **consumed once**; there is **no second confirmation round**. |

Reference implementation (v2 pending-action design, already in the repo):

- `server.js` `registerPendingAction()` (~line 2022): one id per
  proposal, **5-minute expiry**. On expiry the card is edited to
  «لغو شد (زمان تایید گذشت)» (expire `'cancel'`) or has its buttons
  stripped in place (expire `'strip'` — the تایید/لغو pair attached
  to an AI answer, whose text must survive).
- `buttons.js` `LABELS.confirm = '✓ تایید'`, `LABELS.cancel = '✕ لغو'`,
  callbacks `confirm:<id>:yes` / `confirm:<id>:no`; the pair appears
  **only** on a message that proposes an action.
- `server.js` `createConfirm()` + `confirmTextFor()` kinds:
  `clear-memory`, `file-delete`, `purchase`, `game-build`,
  `site-build`, `doc-build` (extend with a new kind per new write).
- Single-confirm rule (`server.js` ~2061): one approval consumes the
  request; the action starts **immediately** — no second round, ever.
- Draft-first (`drafts.js`): builds/sends go draft → review →
  approve → execute, with the file verified on disk before sending.

**What counts as a WRITE (gated):** Telegram send to a channel/group
or a user other than the requester, Gmail send, Supabase insert,
Cloudflare deploy/worker update, file delete, server-file upload,
order/purchase, trade, stream start / RTMP push, userbot actions
(join/call/post as Soma), credential intake, cache-clean/disk writes
that destroy data. **What does not count:** the bot's own chat reply
to the requester, any read, any local computation, draft creation
itself (the draft IS the proposal).

**Per-row gate column below** marks every API `READ` or `WRITE`.
Every `WRITE` row is approval-gated by this rule. Keyed READ APIs
(Gemini, Spotify search, …) need the key but **no approval** — the
key is not the gate; the write is.

---

## 1. AI / brain

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| Gemini OpenAI-compat `generativelanguage.googleapis.com/v1beta/openai/chat/completions` (`ai.js`, `server.js`) — models `gemini-3.8-flash`, `3.5-flash`, `3-flash-preview`, `3.5-flash-lite` | Yes — `GEMINI_API_KEY`, `GEMINI_API_KEY_2` | **wired** | READ | `gemini-2.5-flash` is 404-dead, never a lane. Startup probe picks the strongest answering model; lite is last. |
| Pollinations text `text.pollinations.ai/<prompt>` (`ai.js` last-resort lane) | No | **wired** | READ | Only after every Gemini lane AND every aifallback lane exhausts. Plain text only, no vision/tools. Proven 200 from this VM 2026-12-01. |
| BlockRun `blockrun.ai/api/v1/chat/completions` (`aifallback.js`, **wired 2026-12-02**) — keyless gateway over NVIDIA-hosted open models; free models = input AND output price 0 from live `GET /models`, tried in preference order (Bolt first — it answered correct Persian live 2026-12-02); `FREE_MODEL_FAILED` retries the same model once, then the next model; 429 backs off with no retry; reasoning models get max_tokens 1024 | No — no key, no signup, no wallet | **wired** | READ | LAST lane, after Pollinations. Free-tier terms allow the host to use prompts for service improvement — no sensitive data (same rule as the other free lanes). Free capacity exhausts often (probed 2026-12-02: Bolt answered; Ultra + Glimmer `FREE_MODEL_FAILED` at probe time; `/models` lists 121 models, 8 free). Stub-fetch suite `test/v6.4-blockrun.js`. Live probe owed at restart. |
| MegaSeek `api.megaseek.dev/v1/chat/completions` (`aifallback.js`, **wired 2026-12-05**) — model `deepseek-v4.1-flash` (default, `MEGASEEK_MODEL` overrides) | Yes — `MEGASEEK_API_KEY` | **wired** (key stored in Codespaces secrets 2026-12-05) | READ | FIRST fallback after Gemini (user order 2026-12-05; chain from the main chat: Gemini → MegaSeek → Groq → OpenRouter → Gonka). DeepSeek V4.1 Flash endpoint, operator fully anonymous — fallback ONLY, never a main lane. Live-probed healthy 2026-12-03/04 on the other bots (Persian chat, coding, JSON, tools all correct). Stub-fetch suite `test/v6.4-megaseek.js`. Live probe owed at restart. |
| TokenRouter `api.tokenrouter.com/v1/chat/completions` (`aifallback.js`, **wired 2026-12-02**) — model `deepseek/deepseek-v4.1-flash-1017-free` (free DeepSeek lane) | Yes — `TOKENROUTER_API_KEY` | **wired** | READ | The user's picked fallback lane (2026-12-02): tried second after Gemini (after MegaSeek, user order 2026-12-05), before Groq/OpenRouter/Pollinations — in `ai.js` `aiText()` AND the `server.js` chat path (`tryFallbackLanes`). Key in Codespaces secrets (from Soma's Saved Messages 27 Nov 2026). OpenAI-compat shape; stub-fetch suite `test/v6.4-tokenrouter.js`. |
| Groq `api.groq.com/openai/v1/chat/completions` (`aifallback.js`, **wired 2026-12-02**) — model `openai/gpt-oss-120b` (default, `GROQ_MODEL` overrides; the old default `llama-3.3-70b-versatile` 404s on the user's key — no Llama model is served) | Yes — `GROQ_API_KEY` (free, console.groq.com/keys) | **wired** (key stored in Codespaces secrets 2026-12-02) | READ | OpenAI-compat shape; fastest lane (~15 s, tested healthy 2026-12-02). |
| FreeModel `freemodel.in/v1/chat/completions` (`aifallback.js`, **wired 2026-12-02**) — model `claude-haiku-5.5` (default, `FREEMODEL_MODEL` overrides; alternate `deepseek-v4.1-flash-1017`) | Yes — `FREEMODEL_API_KEY` (+ spare `FREEMODEL_API_KEY_2`) | **wired** (key stored in Codespaces secrets 2026-12-02) | READ | Both keys tested healthy 2026-12-02. Never hardcode `claude-sonnet-5-5` — it 404s (no longer exists). |
| LiteRouter `api.literouter.com/v1/chat/completions` (`aifallback.js`, **wired 2026-12-02**) — model `deepseek-v3.2:free` (default, `LITEROUTER_MODEL` overrides; 1,915 models behind one key, free variants use `:free`) | Yes — `LITEROUTER_API_KEY` | **wired** (key stored in Codespaces secrets 2026-12-02) | READ | Tested healthy 2026-12-02. |
| Gonka `api.gonkarouter.io/v1/chat/completions` (`aifallback.js`, **wired 2026-12-02**) — model `deepseek-ai/DeepSeek-V4-Flash-0731` (default, `GONKA_MODEL` overrides) | Yes — `GONKA_API_KEY` + `_2`..`_5` (five keys; the lane rotates across them on 401/403/429) | **wired** (key stored in Codespaces secrets 2026-12-02) | READ | Tested healthy 2026-12-02. Never use `zai-org/GLM-5.3-Flash` as a lane model — it burns its token budget on reasoning and returns empty replies. |
| OpenRouter `openrouter.ai/api/v1/chat/completions` (`aifallback.js`, **new v6.4**) | Yes — `OPENROUTER_API_KEY` + `OPENROUTER_MODEL` | **pending** (client wired; key being added by the user 2026-12-05, model still missing — the lane stays skipped until `OPENROUTER_MODEL` names a free model; live probe at restart confirms the key) | READ | No hardcoded default model — ids rotate; the lane is skipped with an honest "model not set" until `OPENROUTER_MODEL` names one from openrouter.ai/models. |
| Inception / Mercury `api.inceptionlabs.ai/v1/chat/completions` (`aifallback.js`, **wired 2026-12-02**) — model `mercury-3` (default, `INCEPTION_MODEL` overrides) | Yes — `INCEPTION_API_KEY` | **wired** (key stored in Codespaces secrets 2026-12-02) | READ | Tested healthy 2026-12-02 (chat mercury-3, HTTP 200). Mercury burns reasoning tokens first — the lane uses minMaxTokens 500, or a small cap returns an empty reply. Never use `mercury-decide` (decision model, not chat). Sign-up grant is 100M free tokens that do NOT refill; mercury-3 spends the fewest reasoning tokens per call. |
| OneAI `api.oneaiapikey.com/v1/chat/completions` (`aifallback.js`, **wired 2026-12-02**) — model `deepseek-deepseek-v4.1-flash:free` (default, `ONEAI_MODEL` overrides) | Yes — `ONEAI_API_KEY` | **wired** (key stored in Codespaces secrets 2026-12-02 03:09) | READ | Tested healthy 2026-12-02 via the gateway probe. Do NOT build on one model id — the gateway auto-routes a busy/capped free model to a backup. Limits (shared with the user's other agents): 100 req/day + 3M tokens/account, ONE concurrent request (2nd → 429 `free_lane_busy`); a 429/`models_busy` is a lane failure that falls through, never a retry loop. |
| Kimi on NVIDIA NIM (original Hermes lane, probed good, 66–85 s/call) | Yes — key in Soma's Saved Messages | **pending** (no client) | READ | Same as Inception: base URL + model id to confirm at recovery. |
| CosmoX router | Yes — `GEMINI_API_KEY` + `LLM_KIWI_API_KEY` (both in Codespaces secrets) | **blocked** | READ | Probe FAILED 2026-12-01 ~17:08: no model answer (Gemini 503 overloaded; kiwi 403 from codespace network; failover leaked 400 as 502). Do NOT wire without a new probe. |
| LLM.kiwi (CosmoX fallback leg) | Yes — `LLM_KIWI_API_KEY` | **blocked** | READ | 403 from the codespace network ("datacenter/hosting providers … banned"). Dead as a fallback lane. |
| DeepL `api-free.deepl.com` / `api.deepl.com` `/v2/translate` (`translate.js`, **new v6.4**, translation only) | Yes — `DEEPL_API_KEY` (free tier 500k chars/month; `:fx` key → free host) | **pending** (client wired, key missing) | READ | Header `DeepL-Auth-Key` only (query/body auth 403s since 2025-11-01). 403 = key/host mismatch; 456 = monthly quota. **No Persian (FA)** in DeepL's target list — fa targets skip DeepL honestly. |

## 2. Live data — search, weather, prices, time, holidays

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| DuckDuckGo HTML `html.duckduckgo.com/html/` + Lite `lite.duckduckgo.com/lite/` (`live.js` `searchWeb`) | No | **wired** | READ | Both returned HTTP 202 with zero results from this VM 2026-12-01 (bot-check); Bing is the live fallback. |
| Bing RSS `bing.com/search?format=rss` (`live.js`) | No | **wired** | READ | Verified live 2026-12-01: real results with clean `<link>` URLs. |
| Google News RSS `news.google.com/rss/search` | No | **blocked** | READ | Timed out after 20 s (0 bytes) from this VM 2026-12-02. Search lanes already cover news; NOT wired — needs a codespace re-probe. |
| Open-Meteo geocoding `geocoding-api.open-meteo.com/v1/search` + forecast `api.open-meteo.com/v1/forecast` (`live.js`) | No | **wired** | READ | Fa→Latin alias table + Nominatim chain; 7-day forecast wired (`getWeatherForecast`). |
| Nominatim `nominatim.openstreetmap.org/search` (+ reverse) (`live.js` `searchPlaces`) | No | **wired** | READ | Free, no key. Routing/directions NOT wired — no routing API; the bot says so plainly. |
| TGJU `api.tgju.org/v1/market/indicator/summary-table-data/<key>` (`live.js` dollar `price_dollar_rl`, gold `geram18`, coin `sekke`) | No | **wired** | READ | Coin keys all 500 from this VM — gram price returns, coin says plainly it did not answer. |
| ExchangeRate-API `open.er-api.com/v6/latest/USD` (`currency.js`) | No | **wired** | READ | 160+ currencies; IRR leg is the TGJU market close, cross-rates labelled `computed: true`. |
| timeapi.io `timeapi.io/api/time/current/zone?timeZone=…` (`worldtime.js`, **new v6.4**) | No | **wired** (unverified live) | READ | Primary live-clock lane. **Both time APIs timed out (20 s, 0 bytes) from this VM 2026-12-02** — Intl result is always returned; the live lane is reported separately and needs a codespace re-probe. |
| WorldTimeAPI `worldtimeapi.org/api/timezone/…` (`worldtime.js`, **new v6.4**) | No | **wired** (unverified live) | READ | Fallback live-clock lane (1 req/sec). Same VM timeout caveat as timeapi.io. |
| Nager.Date `date.nager.at/api/v3/PublicHolidays/{year}/{cc}` (+ `NextPublicHolidays`, `IsPublicHoliday`, `AvailableCountries`) (`holidays.js`, **new v6.4**) | No | **wired** | READ | Verified live 2026-12-02: US 2026 HTTP 200 with real entries. **Iran: HTTP 204 EMPTY — Nager has no Iran data**; Iranian holidays stay on the Jalali occasions in `calendar.js`. |

## 3. Film / TV / subtitles (TMDB + posters owned by the skills worker — record-only here)

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| TMDB via Family Night proxy `family-night-api.alirezadoe8.workers.dev/v1/tmdb` (`knowledge.js`, `media.js` poster) | No (proxy, no key) | **wired** | READ | Owner: skills worker (film-poster/TMDB). Search/trending/details/TV/airing_today verified live. Poster art from `image.tmdb.org` (no key). NOT edited in this pass. |
| OMDb `omdbapi.com` (box office / ratings) | Yes — `OMDB_API_KEY` (free, 1,000 req/day) | **pending** (no client) | READ | `cinema-news-box-office-trailers` is search-only today; OMDb unlocks real box-office + IMDb ratings. Free key from omdbapi.com/apikey.aspx → Codespaces secret `OMDB_API_KEY`. |
| YouTube Data API v3 `youtube.googleapis.com` (trailers) | Yes — `YOUTUBE_API_KEY` | **pending** (no client) | READ | Trailers need a real lookup, not a search snippet. Owner note: TMDB/film module belongs to the skills worker — wire at reconcile time, do not duplicate. |
| SubSource `api.subsource.net/api/v1` (`subsource.js`) | Yes — `SUBSOURCE_API_KEY` (free: 60/min, 1,800/hr, 7,200/day) | **pending** (client wired, key missing) | READ | Header `X-API-Key` only, never in a URL. Exact param/field names unverified until the first live run with the real key. |
| Subscene `subscene.com/subtitles/searchbytitle` (`skills.js` `find-persian-subtitles`) | No | **blocked** | READ | 403 from this VM (anti-bot). Honestly fails; SubSource is the real path. |
| TMDB videos / trailers endpoint (via the same proxy) | No | **record-only** | READ | Skills worker's module; if the proxy exposes videos, the trailer lookup belongs there, not in a new file here. |

## 4. Crypto

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| CoinGecko `api.coingecko.com/api/v3` — `simple/price`, `market_chart` (`crypto.js`) | No | **wired** | READ | Verified 200 live 2026-12-01. Free tier ~10–30 calls/min; 429 named, chain moves on. |
| CoinPaprika `api.coinpaprika.com/v1/tickers/<id>` (`crypto.js`) | No | **wired** | READ | Verified 200 live 2026-12-01. |
| Kraken `api.kraken.com/0/public` — `Ticker`, `OHLC` (`crypto.js`) | No | **wired** | READ | Verified 200 live 2026-12-01. |
| Binance public API | No | **blocked** | READ | HTTP 451 from this VM (geo-block), ticker + klines. NOT in the chain; re-probe from the codespace before adding back. |
| ccxt public market data (`crypto-ccxt.py`, `crypto.js` `ccxtMarket`) | No | **wired** | READ | Public endpoints only — the tool takes no key arguments by construction, so it can never trade. |
| Exchange trading (any exchange API) | Yes — exchange API key (trade-only, no withdrawal) | **blocked** (refused by design) | **WRITE — approval-gated** | `crypto.js` `trade()` refuses with `needsKey: true` and names exactly what is missing. If ever wired: key via the bot's secure credential flow + approval card per trade. Never faked. |

## 5. Sports scores (owned by the v6.1 coordinator — record-only here)

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| ESPN `site.api.espn.com/apis/site/v2/sports/soccer` — scoreboard/search/team (`knowledge.js`) | No | **wired** | READ | Verified live 2026-12-01: eng.1/ger.1/ger.2 scoreboards 200. Slow from this VM (~10–15 s), 30 s timeout. Owner: v6.1 coordinator. NOT edited in this pass. |
| FotMob `fotmob.com/api` (`knowledge.js`) | No | **blocked** | READ | 404 from this VM (also 404 with timezone param). May work from the codespace IP — needs a live re-check there. |
| SofaScore `sofascore.com/api/v1` (`knowledge.js`) | No | **blocked** | READ | 403 `{"error":{"code":403,"reason":"challenge"}}` from this VM. Same codespace re-check caveat. |
| football-data.org `api.football-data.org/v4` | Yes — `FOOTBALL_DATA_API_KEY` (free tier) | **pending** (no client) | READ | The keyed fallback if ESPN/FotMob/SofaScore all fail. Owner: v6.1 coordinator — record for reconcile time. |
| Transfermarkt search page (`knowledge.js` `searchTransfermarkt`) | No | **wired** (browser-only) | READ | Page fetchable by plain curl (200, 32 player rows); parsers fixture-tested, live browser verification owed. |

## 6. News

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| Web search (DDG + Bing RSS, §2) as news source (`live.js` `searchNews`, `searchNewsBySkill`) | No | **wired** | READ | All five news skills share this one search; each appends its own filter and names its query. |
| NewsAPI `newsapi.org/v2` | Yes — `NEWSAPI_API_KEY` (free tier) | **pending** (no client) | READ | Not needed while search lanes answer; unlocks structured headlines + sources. Only if the user wants a dedicated news feed. |
| Google News RSS | No | **blocked** | READ | See §2 — VM timeout, not wired. |

## 7. Social

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| Instagram `i.instagram.com/api/v1/users/web_profile_info/` (`social.js`) | No | **wired** | READ | Often 401/403 from datacentre IPs — reported honestly as "needs a logged-in session", never papered over. |
| TikTok via TikWM `tikwm.com/api/user/info`, `/user/posts` (`social.js`) | No | **wired** | READ | Keyless public API; real counts. |
| X syndication `cdn.syndication.twimg.com/timeline/profile` (`social.js`) | No | **wired** | READ | Recent tweets + counts; follower counts need the logged-in API — said plainly. |
| Pinterest public profile page (`social.js`) | No | **wired** | READ | Login-walled pages reported honestly. |
| SoundCloud oEmbed `soundcloud.com/oembed` (`social.js`) | No | **wired** | READ | Full search needs a client id (below). |
| SoundCloud API `api-v2.soundcloud.com/search/tracks` (`social.js`) | Yes — `SOUNDCLOUD_CLIENT_ID` (free, soundcloud.com/you/apps) | **pending** (client wired, key missing) | READ | Without it, search falls back to a live web search and says so. |
| Spotify `accounts.spotify.com/api/token` + `api.spotify.com/v1/search` (`social.js`) | Yes — `SPOTIFY_CLIENT_ID` + `SPOTIFY_CLIENT_SECRET` (free, developer.spotify.com/dashboard) | **pending** (client wired, keys missing) | READ | Real client-credentials flow; no credentials → honest error naming both. |
| Telegram public channel pages `t.me/s/<name>` (`skills.js` `telegram-public`, `tgsearch.js`, `social-watch.js`) | No | **wired** | READ | Public only; private channels/chats are never read. |
| Reddit public JSON (`platforms.js`) | No | **wired** | READ | Public JSON endpoints. |
| LinkedIn / Snapchat / Discord | — | **blocked** | — | No verified public route; the bot refuses plainly (`platforms.js`). |

## 8. Shopping / prices

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| Torob `api.torob.com/v4/base-product/search/` (`shopping.js`) | No | **wired** | READ | Verified 200 live 2026-12-01: real rial prices per product. Primary price lane. |
| Web search price lanes (`live.js` via `shopping.js` `comparePrices`) | No | **wired** | READ | Digikala HTML returns a ~15 KB bot-guard shell — prices come via search snippets, never scraped. |
| Shop checkout / purchase (any store) | Yes — store account + payment | **blocked** (draft-only by design) | **WRITE — approval-gated** | `shopping.js` `prepareOrder` is a DRAFT only: confirmed + account + payment named, and still never executes — no logged-in shop session, no wallet. Final checkout is his step. |

## 9. Music / audio identification

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| AudD `api.audd.io` (`music.js` `identifyByFile`) | Yes — `AUDD_API_TOKEN` (free key from audd.io) | **pending** (client wired, key missing) | READ | Multipart file upload; without it only text/lyrics search works. |
| MusicBrainz `musicbrainz.org/ws/2` + iTunes `itunes.apple.com/search` (`knowledge.js`, `music.js`) | No | **wired** | READ | Text/lyrics search + 30 s previews; never a full copyrighted file. |
| Radio Browser `de1.api.radio-browser.info/json` (`knowledge.js`) | No | **wired** | READ | Verified OK 2026-12-01. |

## 10. Knowledge / research

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| OpenAlex `api.openalex.org/works` (`knowledge.js`) | No | **wired** | READ | Verified OK. Primary paper search. |
| Semantic Scholar `api.semanticscholar.org/graph/v1` | No | **wired** | READ | 429 on shared IPs — handled, falls through. |
| arXiv `export.arxiv.org/api/query` | No | **wired** | READ | Empty from this VM; implemented from the documented shape, failure reported honestly. |
| PubMed E-utilities `eutils.ncbi.nlm.nih.gov/entrez/eutils` | No | **wired** | READ | Verified OK. |
| DOAJ `doaj.org/api`, openFDA `api.fda.gov`, MedlinePlus `wsearch.nlm.nih.gov/ws`, WHO GHO `ghoapi.azureedge.net/api`, Gutendex `gutendex.com` | No | **wired** | READ | All verified OK 2026-12-01 except arXiv/Gutendex (empty from this VM). |
| Wikipedia OpenSearch + REST summary (`wiki.js`) | No | **wired** | READ | `en.wikipedia.org/w/api.php`, `/api/rest_v1/page/summary/`. |
| TheMealDB `themealdb.com/api/json/v1/1/search.php` (`skills.js` `mealdbSearch`) | No | **wired** | READ | Free, no key. No Persian recipes. |
| dictionaryapi.dev `api.dictionaryapi.dev/api/v2/entries/en/` (`skills.js` `dictionaryLookup`) | No | **wired** | READ | Free, no key. |
| SID / Magiran / Civilica / Varzesh3 (`knowledge.js`) | No | **wired** (browser-only) | READ | SID: Cloudflare interstitial from this VM; Magiran: 403; Civilica/Varzesh3: unreachable. Parsers fixture-tested; live browser verification in the codespace still owed. |

## 11. Translation (new v6.4 — §1 has DeepL; the no-key lane is here)

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| MyMemory `api.mymemory.translated.net/get?q=…&langpair=src\|tgt` (`translate.js`, **new v6.4**) | No | **wired** | READ | q ≤ 500 bytes/request (client chunks at 450 bytes); anonymous 5,000 chars/day on the shared IP — **proven live 2026-12-02: HTTP 200 body with `responseStatus: 429` "USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY"**. The client detects the quota warning and refuses plainly; it is never delivered as a translation. `langpair=auto\|tgt` supported. |
| DeepL (see §1) | Yes — `DEEPL_API_KEY` | **pending** | READ | Chain order in `translateText`: AI → DeepL → MyMemory. |
| Google Translate (unofficial endpoint) | No | **blocked** | READ | Unofficial, ToS-grey, no stable contract — deliberately NOT wired. MyMemory is the no-key lane. |

## 12. Comms — Telegram, mail, Drive, cloud (all keyed; writes gated)

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| Telegram Bot API `api.telegram.org` (`telegram.js`, `server.js`) | Yes — `TELEGRAM_BOT_TOKEN` | **wired** | **WRITE — approval-gated** for sends to channels/groups/other users (channel posts, file delivery on approval); the bot's own reply to the requester is not a gated write. Reads (`getChat`, admins, member count) are READ, no approval. | Token from env only. |
| Gmail API `gmail.googleapis.com/gmail/v1` (`email.js`) | Yes — `GMAIL_ACCESS_TOKEN` (OAuth, scopes `gmail.readonly` + `gmail.send`) | **pending** (client wired, token missing) | READ for list/get; **WRITE — approval-gated** for send | No password/IMAP login. Token via the secure credential flow. |
| Google Drive `googleapis.com/drive/v3` + Docs `docs.googleapis.com/v1` (`drive.js`) | Yes — `GOOGLE_DRIVE_TOKEN` (OAuth, `drive.readonly`) | **pending** (client wired, token missing) | READ | Read-only by design (list/search/readDoc). No write client exists. |
| Cloudflare API `api.cloudflare.com/client/v4` (`cloud.js`) — Workers list/get, zones, Supabase REST | Yes — `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`; Supabase `SUPABASE_URL` + `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | **pending** (clients wired, keys missing) | READ for list/get/query; **WRITE — approval-gated** for any deploy, worker update, or insert | Deploys also need the user's explicit Cloudflare account pick (standing rule) before any deploy, even with approval. |
| Telegram MTProto userbot — Telethon (`userbot/`, `userbot-login.js`, `stream.js`) | Yes — `USERBOT_API_ID` + `USERBOT_API_HASH` (+ QR/phone login by the user) | **pending** (code built, never logged in) | **WRITE — approval-gated** for join/call/post as the user account | Owner: telegram-mcp/userbot work is done as far as this pass goes — login itself needs the user (QR/phone + code) and has never run. No session exists in the repo. |
| Telegram RTMP ingest `rtmps://…` (live-stream key, `stream.js`) | Yes — per-stream ingest key (user-supplied, masked, never logged) | **wired** | **WRITE — approval-gated** (publishing a live stream) | The key alone carries no media; media comes from the file link. `maskRtmpUrl` hides the key everywhere. |

## 13. Temp mail / temp numbers

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| GuerrillaMail `api.guerrillamail.com/ajax.php` (`tempmail.js`, `temp-email.js`) | No | **wired** | READ | Verified from this VM. 5 s rate limit, max 3 addresses per run. |
| mail.tm `api.mail.tm` (`temp-email.js`) | No | **wired** | READ | Semi-verified. |
| 1secmail `1secmail.com/api/v1/` (`temp-email.js`) | No | **wired** | READ | Unverified. |
| freephonenum.com (`temp-number.js`) | No | **wired** | READ | Verified from this VM (number page + real message read). Public numbers: the code is visible to everyone (warned once). |
| receive-smss.com (`temp-number.js`) | No | **wired** | READ | Unverified. |
| sms24.me (`temp-number.js`) | No | **blocked** | READ | 403 from this VM. |
| SMS-Activate `api.sms-activate.ae/stubs/handler_api.php` (`temp-number.js`) | Yes — `SMS_ACTIVATE_API_KEY` | **pending** (client wired, key missing) | READ for balance; **WRITE — approval-gated** for any paid number (and `paidGetNumber` refuses without explicit `confirmSpend` + price cap — never spends on its own) | Paid only ever checks balance until the user confirms with a cap. |
| 5sim `5sim.net/v1` (`temp-number.js`) | Yes — `FIVESIM_API_KEY` | **pending** | READ / **WRITE — approval-gated** (paid) | Same rule as SMS-Activate. |
| Quackr `quackr.io/stubs/handler_api.php` (`temp-number.js`) | Yes — `QUACKR_API_KEY` | **pending** | READ / **WRITE — approval-gated** (paid) | Same rule as SMS-Activate. |

## 14. VPN / network tools

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| ip-api.com `ip-api.com/json/<ip>` (`vpn.js` `ipInfo`) | No | **wired** | READ | Free, 45 req/min. |
| DNS (node `dns`), TCP ping, HTTP timing, CDN header check (`vpn.js`) | No | **wired** | READ | No external API; local measurement. |
| Xray / sing-box binaries (`vpn.js`, `scripts/install-vpn-tools.sh`) | No (binaries, not APIs) | **wired** (code) / install-gated | READ for test/validate; **WRITE — approval-gated** for applying a config that routes traffic | Config values (UUIDs/passwords) are never logged, never written outside `/tmp`, masked on display. |

## 15. Media generation / download

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| Pollinations image `image.pollinations.ai/prompt/…` (`media.js`, `create.js`) | No | **wired** | READ | 1 image / 45 s per IP; 402 `FREE_LIMIT` when exceeded, 503 when busy — both reported plainly. `nologo=true`. |
| yt-dlp (CLI, `media.js` `downloadMedia`) | No | **wired** | READ | Real files on disk, ffprobe-verified before sending. |
| TMDB poster `image.tmdb.org/t/p/w500` (`media.js` `fetchFilmPoster`) | No | **wired** | READ | Official poster art only; when TMDB has no poster the failure is honest — no generated stand-in. Owner: skills worker. |

## 16. Live TV / EPG

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| iptv-org M3U lists `iptv-org.github.io/iptv/…` (`livetv.js`) | No | **wired** | READ | ir.m3u 200 (182 channels), index.m3u 200 — verified 2026-12-01. Per-channel reachability checked live at play time. |
| iptv-org EPG / XMLTV `iptv-org.github.io/epg/…` (`livetv.js` `getEpg`) | No | **blocked** | READ | Every candidate failed from this VM 2026-12-01 (ir.xml/en.xml 404, index.xml + iran.xml + all.xml timeout, epgshare IR 404). `getEpg` tries them in order and reports plainly; never invents a programme. A working guide URL can be added to `EPG_SOURCES` without changing the API. |

## 17. Build / deploy / accounts

| API / endpoint | Key? | Status | Gate | Notes |
|---|---|---|---|---|
| GitHub API `api.github.com` (repo/issue/PR/push) | Yes — `GITHUB_TOKEN` (PAT, user-supplied via the secure flow) | **pending** (no client) | **WRITE — approval-gated** | `dev.js`/`build.js` only write local files today (workflow files, scaffolds). No push client exists in mini-hermes; pushing is the push worker's job. Never push without his tap. |
| Cloudflare Pages/Workers deploy (Wrangler / API) | Yes — `CLOUDFLARE_API_TOKEN` + account pick | **pending** | **WRITE — approval-gated** | Plus the standing rule: explicit Cloudflare account pick before ANY deploy. |
| Browser signup flows (`browse.js` `signupWith`) | User-supplied per-site (email/password he provides) | **wired** | **WRITE — approval-gated** | Real form-filling; captcha/SMS-code/mobile/payment stop the flow honestly. Password is his, never generated by the bot. |
| ApiTap CLI (`apitap.js`) | No (local CLI) | **wired** (wrapper) | READ | Refuses honestly when the CLI is absent. |

## 18. Key slots prepared in this pass (what unlocks, where it goes)

All keys go in **Codespaces secrets** (env vars). Nothing is
hardcoded, no demo/shared key is used, no account is created in his
name, no money is spent to obtain a key (all below are free tiers).

| Env var | Unlocks | Where it goes | Status |
|---|---|---|---|
| `MEGASEEK_API_KEY` | MegaSeek fallback AI lane, `deepseek-v4.1-flash` (`aifallback.js`) — FIRST fallback after Gemini (user order 2026-12-05) | Codespaces secrets (stored 2026-12-05, from Soma's Saved Messages) | **wired 2026-12-05** |
| `MEGASEEK_MODEL` | Overrides the MegaSeek model (default `deepseek-v4.1-flash`) | Codespaces secrets (optional) | **wired 2026-12-05** |
| `TOKENROUTER_API_KEY` | TokenRouter fallback AI lane, `deepseek/deepseek-v4.1-flash-1017-free` (`aifallback.js`) — the picked fallback, tried second after Gemini (after MegaSeek) | Codespaces secrets (stored 2026-12-02, from Soma's Saved Messages 27 Nov 2026) | **wired 2026-12-02** |
| `TOKENROUTER_MODEL` | Overrides the TokenRouter model (default `deepseek/deepseek-v4.1-flash-1017-free`) | Codespaces secrets (optional) | **wired 2026-12-02** |
| `DEEPL_API_KEY` | DeepL translation, 500k chars/month free (`translate.js`) | Codespaces secrets; free key from developers.deepl.com (ends `:fx` → free host) | **new v6.4 — client wired** |
| `GROQ_API_KEY` | Groq fallback AI lane, `openai/gpt-oss-120b` (`aifallback.js`) | Codespaces secrets; free key from console.groq.com/keys | **wired 2026-12-02** (key stored in Codespaces secrets 2026-12-02) |
| `GROQ_MODEL` | Overrides the Groq model (default `openai/gpt-oss-120b`) | Codespaces secrets (optional) | **wired 2026-12-02** |
| `FREEMODEL_API_KEY` | FreeModel fallback AI lane, `claude-haiku-5.5` (`aifallback.js`) | Codespaces secrets | **wired 2026-12-02** (key stored in Codespaces secrets 2026-12-02) |
| `FREEMODEL_API_KEY_2` | Spare FreeModel key (same lane; tried after the first on 401/403/429) | Codespaces secrets | **wired 2026-12-02** (key stored in Codespaces secrets 2026-12-02) |
| `FREEMODEL_MODEL` | Overrides the FreeModel model (default `claude-haiku-5.5`; alternate `deepseek-v4.1-flash-1017`) | Codespaces secrets (optional) | **wired 2026-12-02** |
| `LITEROUTER_API_KEY` | LiteRouter fallback AI lane, `deepseek-v3.2:free` (`aifallback.js`) | Codespaces secrets | **wired 2026-12-02** (key stored in Codespaces secrets 2026-12-02) |
| `LITEROUTER_MODEL` | Overrides the LiteRouter model (default `deepseek-v3.2:free`) | Codespaces secrets (optional) | **wired 2026-12-02** |
| `GONKA_API_KEY` (+ `_2`..`_5`) | Gonka fallback AI lane, `deepseek-ai/DeepSeek-V4-Flash-0731` (`aifallback.js`) — five keys, the lane rotates across them on 401/403/429 | Codespaces secrets | **wired 2026-12-02** (key stored in Codespaces secrets 2026-12-02) |
| `GONKA_MODEL` | Overrides the Gonka model (default `deepseek-ai/DeepSeek-V4-Flash-0731`) | Codespaces secrets (optional) | **wired 2026-12-02** |
| `OPENROUTER_API_KEY` | OpenRouter fallback AI lane (`aifallback.js`) | Codespaces secrets; key from openrouter.ai/keys | **pending** (key being added by the user 2026-12-05; lane still skipped until `OPENROUTER_MODEL` names a free model) |
| `OPENROUTER_MODEL` | The OpenRouter model id (required — no guessed default; pick from openrouter.ai/models, `:free` models are free) | Codespaces secrets | **new v6.4 — client wired** |
| `INCEPTION_API_KEY` | Inception/Mercury fallback AI lane, `mercury-3` (`aifallback.js`) | Codespaces secrets | **wired 2026-12-02** (key stored in Codespaces secrets 2026-12-02) |
| `INCEPTION_MODEL` | Overrides the Inception model (default `mercury-3`; never `mercury-decide`) | Codespaces secrets (optional) | **wired 2026-12-02** |
| `ONEAI_API_KEY` | OneAI fallback AI lane, `deepseek-deepseek-v4.1-flash:free` (`aifallback.js`) — gateway auto-routes a busy/capped free model to a backup | Codespaces secrets | **wired 2026-12-02** (key NOT stored — no OneAI message found in Soma's Saved Messages 03:05; lane skips cleanly until the secret is set) |
| `ONEAI_MODEL` | Overrides the OneAI model (default `deepseek-deepseek-v4.1-flash:free`) | Codespaces secrets (optional) | **wired 2026-12-02** |
| `OMDB_API_KEY` | Box-office + IMDb ratings (`cinema-news` — no client yet) | Codespaces secrets; free key (1,000/day) from omdbapi.com/apikey.aspx | pending, no client |
| `YOUTUBE_API_KEY` | Real trailer lookup (no client yet; skills worker's film module) | Codespaces secrets; Google Cloud Console, YouTube Data API v3 | pending, no client |
| `FOOTBALL_DATA_API_KEY` | Keyed football-scores fallback (v6.1 coordinator's module) | Codespaces secrets; free tier from football-data.org | pending, record-only |
| `NEWSAPI_API_KEY` | Structured news headlines (only if a dedicated feed is wanted) | Codespaces secrets; free tier from newsapi.org | pending, no client |
| `INCEPTION_API_KEY` | Inception/Mercury fallback AI lane, `mercury-3` (`aifallback.js`) — see the key-slot table above | Codespaces secrets | **wired 2026-12-02** |
| (Kimi key) | Kimi on NVIDIA NIM (original Hermes lane) | Already in Soma's Saved Messages — base URL + model id to confirm at recovery | pending, no client |

Previously existing key slots (already wired, unchanged by this pass):
`GEMINI_API_KEY`, `GEMINI_API_KEY_2`, `TELEGRAM_BOT_TOKEN`,
`SUBSOURCE_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
`GMAIL_ACCESS_TOKEN`, `GOOGLE_DRIVE_TOKEN`, `SPOTIFY_CLIENT_ID`,
`SPOTIFY_CLIENT_SECRET`, `AUDD_API_TOKEN`, `SOUNDCLOUD_CLIENT_ID`,
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
`SMS_ACTIVATE_API_KEY`, `FIVESIM_API_KEY`, `QUACKR_API_KEY`,
`USERBOT_API_ID`, `USERBOT_API_HASH`.

## 19. Newly wired in this pass (v6.4) — verification

| Module | What it wires | Verified how |
|---|---|---|
| `translate.js` (new, 14,202 B) | MyMemory no-key translation (chunked ≤450 B, 429/quota detection) + DeepL client (`DEEPL_API_KEY`) + chain AI → DeepL → MyMemory | Docs-verified shapes (MyMemory `get?q&langpair`, DeepL `/v2/translate` + `DeepL-Auth-Key`); **live from this VM 2026-12-02**: MyMemory HTTP 200 body, `responseStatus: 429` quota warning (shared-IP quota exhausted — shape proven, quota path proven). Stub-fetch suite 20/20. |
| `aifallback.js` (new, 7,452 B → extended v6.4 lanes 2026-12-02, MegaSeek first 2026-12-05) | MegaSeek + TokenRouter + Groq + FreeModel + LiteRouter + Gonka + OpenRouter + Inception + OneAI OpenAI-compat fallback lanes (env keys only; Gonka rotates across 5 keys on 401/403/429; Inception minMaxTokens 500; slow-lane timeout floors) + keyless BlockRun LAST lane (after Pollinations; live free list from `GET /models`, preference order, `FREE_MODEL_FAILED` retry-once, 429 back-off, max_tokens 1024) — wired into `ai.js` `aiText()` and the `server.js` chat path (`tryFallbackLanes`, after every Gemini lane, before Pollinations, BlockRun last) | Docs-verified (MegaSeek base + `deepseek-v4.1-flash` from the main-chat chain spec 2026-12-05; TokenRouter base + `deepseek/deepseek-v4.1-flash-1017-free`; Groq base + `openai/gpt-oss-120b`; FreeModel/LiteRouter/Gonka/Inception/OneAI bases + models from live key tests 2026-12-02; OpenRouter base, model from env; BlockRun base + `/models` shape + Bolt live answer 2026-12-02). Stub-fetch suites `test/test-v6.4-apis.js` + `test/v6.4-tokenrouter.js` + `test/v6.4-lanes.js` + `test/v6.4-blockrun.js` + `test/v6.4-megaseek.js`. TokenRouter key in Codespaces secrets since 2026-12-02; ten more secrets confirmed stored 2026-12-02 (Groq, FreeModel x2, LiteRouter, Gonka x5, Inception) + ONEAI_API_KEY stored 2026-12-02 03:09 + MEGASEEK_API_KEY stored 2026-12-05 (verified); OPENROUTER_API_KEY being added by the user 2026-12-05, live probe at restart confirms. First live call owed at restart. |
| `worldtime.js` (new, 8,504 B) | Live world clock: timeapi.io primary, WorldTimeAPI fallback; city→IANA resolution | Docs-verified shapes. **Live from this VM 2026-12-02: BOTH timed out (20 s, 0 bytes)** — lane is unverified live; Intl result is always returned and the live failure is reported separately. Codespace re-probe owed. Stub-fetch suite 20/20. |
| `holidays.js` (new, 7,732 B) | Nager.Date public holidays (year/country, next, is-holiday, countries) | **Live from this VM 2026-12-02**: US 2026 HTTP 200 with real entries (shape proven); **IR 2026 HTTP 204 empty** (no Iran data — proven, not assumed). Stub-fetch suite 20/20. |
| `skills.js` (surgical edits only) | `translation-general` → new chain; `time-timezones` → city-name resolution + live lane (Intl kept as base); `occasions-events` → Nager holidays per country; `cinema-news` note records the OMDb/YouTube key slots | `node --check` clean; `test/test-v6.4-apis.js` 20/20; neighbouring suites: `test/v6.3-crypto.js` 44/44, `test/test-v6-skills.js` 79/80 (the 1 fail is pre-existing subtitle-creation/Whisper-not-installed, untouched by this pass). |
| `test/test-v6.4-apis.js` (new, 14,485 B) | 20 stub-fetch checks for the four new modules + the three edited dispatches | `node test/test-v6.4-apis.js` → **20 passed, 0 failed**. No network used. |

No new installs: all four modules are node built-ins + fetch only
(0 MB). Disk: 103 GB free on this VM — far above the 8 GB guard.

## 20. What remains blocked (cause)

- **Google News RSS** — VM timeout (20 s, 0 bytes) 2026-12-02; not
  wired; codespace re-probe owed. Search lanes cover news meanwhile.
- **WorldTimeAPI + timeapi.io live** — VM timeout 2026-12-02; wired
  with Intl fallback, live lane unverified until a codespace probe.
- **MyMemory daily quota on shared IPs** — the VM's shared IP is
  already at its 5,000-char/day cap (proven 429); the codespace IP
  differs and may work, but the lane must be treated as best-effort
  until proven there.
- **FotMob 404 / SofaScore 403** — VM-dead; ESPN is the working lane
  (v6.1 coordinator owns scores).
- **Subscene 403, sms24.me 403, Binance 451** — geo/anti-bot blocks
  from this VM; alternatives already wired.
- **EPG (all iptv-org guides)** — 404/timeout; `getEpg` reports
  plainly, never invents programmes.
- **No router process** — `ROUTER.md`: no FreeLLMAPI-style router
  exists; `aifallback.js` is nine keyed lanes + keyless BlockRun,
  not a router. The chat path + `aiText()` already fall through
  Gemini → MegaSeek → TokenRouter → Groq → FreeModel → LiteRouter → Gonka →
  OpenRouter → Inception → OneAI → Pollinations → BlockRun; a
  standalone router process is still reconcile-time.
- **telegram-mcp / userbot login** — code built, never logged in;
  needs the user (QR/phone + code). No session exists in the repo.
- **Kimi on NVIDIA NIM** — worked on the original box; base URL +
  model id unverified from this VM; no client guessed.
- **CosmoX + LLM.kiwi** — probe-failed 2026-12-01, do not wire
  without a new probe.
- **Subtitle translation without AI** — `persian-subtitle-translation`
  stays AI-only: its cue-count contract (timestamps copied verbatim,
  exact line counts) makes a naive MyMemory/DeepL fallback unsafe.
  A chunked SRT-aware fallback is future work, not this pass.
- **Trade / purchase / order execution** — refused by design
  (needs key/account + approval; never faked).

## 21. Ownership — modules NOT touched in this pass

`presentation.js`, `buttons.js`, `stream.js`, `live.js`,
`jellykit.js`, `install.js`, `crypto.js`, `subsource.js`, `vpn.js`,
`userbot/`, `media.js`, `transform.js`, `build.js`, all install
scripts — untouched. TMDB/film-poster belongs to the skills worker;
live scores belong to the v6.1 coordinator; telegram-mcp is done.
Their APIs are listed here for reconcile time only. No push was made.
