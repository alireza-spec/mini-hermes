# Mini-Hermes skills

Rebuilt from the Hermes (Altare box) skill set. **Read the provenance line in each file's frontmatter (`source:` / `status:`) before trusting it.**

## What this is

- The main Hermes had 130 skills, taught and verified on the Altare box (batches A–AH, complete 2026-11-26). The box is dead (full disk) and its `~/.hermes/skills/` directory is unreachable — the live skill texts are gone with it.
- What survived on this VM: the **draft texts** prepared here and taught to the box through the console (115 files), plus the verification record (`hermes-skills-progress.json`: batch, line/byte counts, verified dates).
- So 112 of the 130 skills are restored here from their drafts; 7 of those drafts differ in size from the box-verified copy (the box text had later edits — flagged in the file). The other 18 had no draft anywhere and were stubs — they were **rebuilt on this VM on 2026-12-01** from name + stub purpose + manifest metadata + related full skills. They are rebuilds, not the original box texts: if the Altare box returns, diff its originals against these rebuilds.
- ApiTap is skill 131: ordered 2026-11-23; a real 37-line draft exists now (39-line Mini copy), **queued, not yet taught**.
- Six Batch AI subtitle skills (2026-12-01) are also here: translation-general, subtitle-creation, subtitle-correction, subtitle-sync-timing, subtitle-quality-audit, subtitle-formats-styling — drafts only, queued-not-taught.
- Two extra drafts (`film-poster`, `pollinations-image-generation`) exist on this VM but are not in the verified-130 list — status unclear, treat as untaught.

## Counts

- 105 × verified draft (size matches the box copy at verification)
- 7 × verified draft (box copy had later edits — see file)
- 18 × rebuilt on this VM 2026-12-01 (were stubs; originals box-only)
- 1 × skill 131 draft, queued, not yet taught
- 2 × draft on this VM, not in the verified-130 list
- 6 × Batch AI subtitle skills (2026-12-01), drafts only, queued-not-taught
- 139 skill files total + this README.

## Adaptation notes (box → codespace)

- Box paths in the skill texts (`/root/dl/`, `~/.hermes/`, `/root/.hermes/`) do not exist here. Work files go to the codespace workspace or `/tmp`; per-speaker memory stays in RAM only (see `DISK_BUDGET.md`).
- The box ran Node 22 as root; the codespace runs Node 20 as user `node` with passwordless sudo. Commands needing root use `sudo`.
- Secrets are never in these files. Tokens/keys come from repo Codespaces secrets at setup time (see `ROUTER.md`).
- These skills are **reference texts**; execution goes through
  `skills.js` (v4): 84 of 139 are WIRED (run for real via `/skill`),
  the rest return an honest MISSING. `server.js` loads `skills.js`
  and the AI prompt only lists wired skills. See `SKILLS_COVERAGE.md`.

## Index

| Skill | Batch | Verified | Status | Note |
|---|---|---|---|---|
| `3d-heavy-games` | AB | 2026-11-25 | draft_exact | draft, size matches box |
| `account-creation` | V | 2026-11-24 | draft_exact | draft, size matches box |
| `animated-persian-titles` | G | 2026-11-23 | draft_exact | draft, size matches box |
| `apitap` | 131 | 2026-11-23 | queued | skill 131, queued |
| `audio-files` | P | 2026-11-24 | draft_exact | draft, size matches box |
| `audio-news` | AC | 2026-11-25 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `bot-presentation` | K | 2026-11-22 | draft_exact | draft, size matches box |
| `build-apps-bots-scripts` | L | 2026-11-24 | draft_exact | draft, size matches box |
| `buying-assistance` | AG | 2026-11-26 | draft_exact | draft, size matches box |
| `calendars` | AD | 2026-11-25 | draft_exact | draft, size matches box |
| `cinema-news-box-office-trailers` | Z | 2026-11-24 | draft_exact | draft, size matches box |
| `cinematic-color-grading` | G | 2026-11-23 | draft_mismatch | draft, box had later edits |
| `cloudflare` | H | 2026-11-24 | draft_exact | draft, size matches box |
| `collage-quote-cards` | G | 2026-11-24 | draft_exact | draft, size matches box |
| `cooking` | AH | 2026-11-26 | draft_exact | draft, size matches box |
| `credential-setup` | Y | 2026-11-24 | draft_exact | draft, size matches box |
| `data-analysis-charts` | L | 2026-11-24 | draft_exact | draft, size matches box |
| `deep-research-sources` | L | 2026-11-24 | draft_exact | draft, size matches box |
| `domain-availability-check` | D | 2026-11-22 | draft_mismatch | draft, box had later edits |
| `draft-first-workflow` | O | 2026-11-24 | draft_exact | draft, size matches box |
| `email` | AH | 2026-11-26 | draft_exact | draft, size matches box |
| `excel-spreadsheets` | I | 2026-11-24 | draft_exact | draft, size matches box |
| `extract-embedded-subtitles` | D | 2026-11-22 | draft_mismatch | draft, box had later edits |
| `file-memory` | L | 2026-11-24 | draft_exact | draft, size matches box |
| `file-summarization` | C | 2026-11-22 | draft_exact | draft, size matches box |
| `film-apps-sites-bots` | Z | 2026-11-24 | draft_exact | draft, size matches box |
| `film-download-and-stream` | Z | 2026-11-24 | draft_exact | draft, size matches box |
| `film-download-prepare` | A | 2026-11-22 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `film-info-lookup` | B | 2026-11-22 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `film-knowledge-search` | Z | 2026-11-24 | draft_exact | draft, size matches box |
| `film-poster` | ? | ? | unclear | draft, not in verified-130 |
| `film-recommendations` | C | 2026-11-22 | draft_exact | draft, size matches box |
| `film-subtitles` | Z | 2026-11-24 | draft_exact | draft, size matches box |
| `film-taste-memory` | Z | 2026-11-24 | draft_exact | draft, size matches box |
| `finance-currency` | AH | 2026-11-26 | draft_exact | draft, size matches box |
| `find-persian-subtitles` | B | 2026-11-22 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `game-audio-tools` | AB | 2026-11-25 | draft_exact | draft, size matches box |
| `game-coding` | AB | 2026-11-25 | draft_exact | draft, size matches box |
| `game-dev-docs-cloning` | AB | 2026-11-25 | draft_exact | draft, size matches box |
| `game-dialogue-items-content` | AB | 2026-11-25 | draft_exact | draft, size matches box |
| `game-engines` | AB | 2026-11-25 | draft_exact | draft, size matches box |
| `game-graphics-tools` | AB | 2026-11-25 | draft_exact | draft, size matches box |
| `game-knowledge` | AB | 2026-11-25 | draft_exact | draft, size matches box |
| `github` | H | 2026-11-24 | draft_exact | draft, size matches box |
| `instagram` | S | 2026-11-24 | draft_exact | draft, size matches box |
| `instagram-engagement-reading` | U | 2026-11-24 | draft_exact | draft, size matches box |
| `instagram-page-monitoring` | T | 2026-11-24 | draft_exact | draft, size matches box |
| `join-clips-speed` | D | 2026-11-22 | draft_mismatch | draft, box had later edits |
| `language-learning` | AH | 2026-11-26 | draft_exact | draft, size matches box |
| `link-health-check` | B | 2026-11-22 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `live-scores-fixtures` | AA | 2026-11-25 | draft_exact | draft, size matches box |
| `maps-places` | AH | 2026-11-26 | draft_exact | draft, size matches box |
| `match-player-analysis` | AA | 2026-11-25 | draft_exact | draft, size matches box |
| `media-editing` | F | 2026-11-23 | draft_exact | draft, size matches box |
| `meme-maker` | G | 2026-11-24 | draft_exact | draft, size matches box |
| `morning-briefing` | L | 2026-11-24 | draft_exact | draft, size matches box |
| `new-releases-episode-tracking` | Z | 2026-11-24 | draft_exact | draft, size matches box |
| `news-all-fields` | AC | 2026-11-25 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `news-analysis` | AC | 2026-11-25 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `news-gathering-sources` | AC | 2026-11-25 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `news-understanding-topics` | AC | 2026-11-25 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `news-updates-sources` | AC | 2026-11-25 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `occasions-events` | AD | 2026-11-25 | draft_exact | draft, size matches box |
| `other-social` | W | 2026-11-24 | draft_exact | draft, size matches box |
| `page-watcher` | D | 2026-11-22 | draft_mismatch | draft, box had later edits |
| `persian-subtitle-translation` | A | 2026-11-22 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `persian-text-on-video` | D | 2026-11-22 | draft_mismatch | draft, box had later edits |
| `photo-slideshow-music` | G | 2026-11-24 | draft_exact | draft, size matches box |
| `pinterest` | W | 2026-11-24 | draft_exact | draft, size matches box |
| `pollinations-image-generation` | ? | ? | unclear | draft, not in verified-130 |
| `powerpoint-presentations` | I | 2026-11-24 | draft_exact | draft, size matches box |
| `price-tracking-analysis` | AG | 2026-11-26 | draft_exact | draft, size matches box |
| `product-checking-reviews` | AG | 2026-11-26 | draft_exact | draft, size matches box |
| `product-search-lists` | AG | 2026-11-26 | draft_exact | draft, size matches box |
| `reminders-notes` | B | 2026-11-22 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `render-screenshots` | N | 2026-11-24 | draft_exact | draft, size matches box |
| `reverse-api-engineer` | M | 2026-11-24 | draft_exact | draft, size matches box |
| `run-optimize-games` | AB | 2026-11-25 | draft_exact | draft, size matches box |
| `scheduled-reports` | C | 2026-11-22 | draft_exact | draft, size matches box |
| `security-passwords` | AH | 2026-11-26 | draft_exact | draft, size matches box |
| `selling-listing-design` | AG | 2026-11-26 | draft_exact | draft, size matches box |
| `server-file-management` | A | 2026-11-22 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `server-rebuild-backup` | L | 2026-11-24 | draft_exact | draft, size matches box |
| `server-security-guard` | L | 2026-11-24 | draft_exact | draft, size matches box |
| `server-status` | A | 2026-11-22 | draft_exact | draft, size matches box |
| `settings-backup` | B | 2026-11-22 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `shopping-site-extraction` | AG | 2026-11-26 | draft_exact | draft, size matches box |
| `site-bot-health-checks` | A | 2026-11-22 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `song-identification-music` | AH | 2026-11-26 | draft_exact | draft, size matches box |
| `soundcloud` | W | 2026-11-24 | draft_exact | draft, size matches box |
| `sports-conversion-tools` | AA | 2026-11-25 | draft_exact | draft, size matches box |
| `sports-knowledge` | AA | 2026-11-25 | draft_exact | draft, size matches box |
| `sports-recognition` | AA | 2026-11-25 | draft_exact | draft, size matches box |
| `sports-reminders-alerts` | AA | 2026-11-25 | draft_exact | draft, size matches box |
| `sports-setup` | AA | 2026-11-25 | draft_exact | draft, size matches box |
| `sports-transfer-news` | AA | 2026-11-25 | draft_exact | draft, size matches box |
| `spotify` | W | 2026-11-24 | draft_exact | draft, size matches box |
| `sticker-gif-maker` | C | 2026-11-22 | draft_exact | draft, size matches box |
| `study-buddy-arshad` | L | 2026-11-24 | draft_exact | draft, size matches box |
| `subtitle-correction` | Batch AI | 2026-12-01 | draft | Batch AI draft, queued-not-taught |
| `subtitle-creation` | Batch AI | 2026-12-01 | draft | Batch AI draft, queued-not-taught |
| `subtitle-formats-styling` | Batch AI | 2026-12-01 | draft | Batch AI draft, queued-not-taught |
| `subtitle-quality-audit` | Batch AI | 2026-12-01 | draft | Batch AI draft, queued-not-taught |
| `subtitle-sync-timing` | Batch AI | 2026-12-01 | draft | Batch AI draft, queued-not-taught |
| `supabase` | H | 2026-11-24 | draft_exact | draft, size matches box |
| `telegram-bot-building` | AE | 2026-11-25 | draft_exact | draft, size matches box |
| `telegram-bot-creation` | X | 2026-11-24 | draft_exact | draft, size matches box |
| `telegram-channel-group-management` | X | 2026-11-24 | draft_exact | draft, size matches box |
| `telegram-messaging` | X | 2026-11-24 | draft_exact | draft, size matches box |
| `telegram-public` | X | 2026-11-24 | draft_exact | draft, size matches box |
| `telegram-search-awareness` | X | 2026-11-24 | draft_exact | draft, size matches box |
| `telegram-streaming` | A | 2026-11-22 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `telegram-streaming-userbot` | X | 2026-11-24 | draft_exact | draft, size matches box |
| `temp-email-accounts` | E | 2026-11-23 | draft_exact | draft, size matches box |
| `thumbnails` | Q | 2026-11-24 | draft_exact | draft, size matches box |
| `tiktok` | W | 2026-11-24 | draft_exact | draft, size matches box |
| `time-timezones` | AD | 2026-11-25 | draft_exact | draft, size matches box |
| `transient-secrets` | J | 2026-11-24 | draft_exact | draft, size matches box |
| `transitions-intro-outro` | G | 2026-11-24 | draft_exact | draft, size matches box |
| `translation-general` | Batch AI | 2026-12-01 | draft | Batch AI draft, queued-not-taught |
| `travel` | AH | 2026-11-26 | draft_exact | draft, size matches box |
| `vertical-video-blurred-bg` | G | 2026-11-24 | draft_exact | draft, size matches box |
| `video-convert-trim-compress` | B | 2026-11-22 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `video-download-yt-dlp` | C | 2026-11-22 | draft_exact | draft, size matches box |
| `visual-video-news` | AC | 2026-11-25 | rebuilt | Rebuilt on this VM 2026-12-01; original box-only |
| `watchlist` | C | 2026-11-22 | draft_exact | draft, size matches box |
| `watermark` | D | 2026-11-22 | draft_mismatch | draft, box had later edits |
| `weather-analysis-forecast` | AD | 2026-11-25 | draft_exact | draft, size matches box |
| `weather-data` | AD | 2026-11-25 | draft_exact | draft, size matches box |
| `web-extraction-scraper` | E | 2026-11-23 | draft_exact | draft, size matches box |
| `website-analysis` | AF | 2026-11-25 | draft_exact | draft, size matches box |
| `website-building` | AF | 2026-11-25 | draft_exact | draft, size matches box |
| `website-design` | AF | 2026-11-25 | draft_exact | draft, size matches box |
| `website-editing-maintenance` | AF | 2026-11-25 | draft_exact | draft, size matches box |
| `website-extraction` | AF | 2026-11-25 | draft_exact | draft, size matches box |
| `website-launch-hosting` | AF | 2026-11-25 | draft_exact | draft, size matches box |
| `word-documents` | I | 2026-11-24 | draft_exact | draft, size matches box |
| `x-twitter` | W | 2026-11-24 | draft_exact | draft, size matches box |
| `youtube` | R | 2026-11-24 | draft_exact | draft, size matches box |

