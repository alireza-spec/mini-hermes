---
name: subtitle-search
description: Search and download real subtitles for a film or series from SubSource — Persian first — and verify the SRT on disk before delivering it.
source: new skill built on this VM 2026-12-02 (Mini-Hermes SUBTITLE-TOOLS, user order 2026-12-02 00:04); code wired in subsource.js + skills.js. NOT taught on the original Altare box and NOT live-verified yet — the SubSource API key is PENDING until deploy (see Key below). Do not present it as a taught or live-verified skill.
status: queued-not-taught
---

# Subtitle Search (SubSource)

Use when Alireza asks to find or download subtitles for a film or series — Persian first, any language on request. Search → pick → download → verify the SRT on disk → deliver. Never invent a subtitle, never deliver an unverified file.

## Key (hard rule)

- The SubSource API key comes ONLY from the environment: `SUBSOURCE_API_KEY` (a Codespaces secret, set at deploy time from Soma's Saved Messages, labeled "SubSource API key").
- NEVER ask for the key in chat. NEVER put a key value in any file, log, or report. NEVER read Soma's Saved Messages for it.
- If the key is absent, the client says so plainly and tells him to add `SUBSOURCE_API_KEY` to Codespaces secrets — it never fakes results and never falls back to invented subtitles.
- If the key is wrong, the API answers 401 and the client says the key is wrong — again without ever showing the key.

## Tools

- `subsource.js` — live SubSource client (search movies, list subtitles, download ZIP, extract the SRT, verify on disk). Node built-ins only.
- `subtitles.js` — SRT parse + audit used to verify every downloaded file before delivery.
- Official API: base `https://api.subsource.net/api/v1`, auth `X-API-Key` header.
  - `GET /movies/search?searchType=text&q=...` — title lookup (live-verified 2026-12-02: `query=` alone returns 400 "Missing searchType").
  - `GET /subtitles?movieId=...&language=...&limit=100` (+ `season`, `episode`) — subtitle list, most-downloaded first.
  - `GET /subtitles/{id}/download` — ZIP archive; a TV season pack holds one SRT per episode, picked by `S01E02` name.
  - Free key limits: 60 requests/min, 1,800/hour, 7,200/day. 429 names the wait in seconds.
- `curl` to fetch subtitle files: `curl --version` (install: `sudo apt install curl`).
- `ffmpeg` to check a video and burn subtitles: `ffmpeg -version` (install: `sudo apt install ffmpeg`).

## What it can do

- Search SubSource by title and year, in the format he needs (SRT).
- List Persian subtitles for the exact release, most-downloaded first, with release name, download count, and uploader — and let him pick one.
- Download the picked subtitle, unzip it, pick the right episode out of a season pack, verify the SRT parses (cue count, no broken timing), and write the verified `.srt` to disk before delivering it.
- Say plainly when no Persian subtitle exists for that release — including when subtitles exist only in other languages (it names those languages).
- Hand the verified file to the translation skill (`persian-subtitle-translation`) when he asks for a translation, and to the sync/fix skills (`subtitle-sync-timing`, `subtitle-quality-audit`, `subtitle-correction`) when he asks for timing or fixes.

## Honesty (user order 2026-12-02 00:08 — no exceptions)

- NEVER say a subtitle was found, downloaded, fixed, or delivered unless it really was — with the execution behind it. A "done" claim needs BOTH a real execution AND a verification, every time.
- Search: "found" means the SubSource API actually returned that subtitle in this run. A subtitle never fetched is never reported as found. An empty result says plainly what was searched (title, year, language) and that nothing came back.
- Download: "downloaded" means the ZIP/SRT bytes actually arrived AND the SRT parsed (`parseSrt` ok) AND the file was written and its byte size on disk matches. The reply carries the verification evidence: source (SubSource), subtitle id, release name, cue count, bytes on disk, audit issue count.
- If any step fails (no key, 401, 429, no match, bad SRT), the reply says what ran, what failed, and what is needed next — never a success line.
- The same rule binds every subtitle flow, not just search: audit/fix/sync/translation say "done" only with the verified counts from the real file (see `subtitles.js` `buildSrtFixCaption` — 0 changes never says "اصلاح شد").

- «زیرنویس فارسیشو پیدا کن» — find its Persian subtitles.
- «زیرنویسشو دانلود کن» — download its subtitles.
- «زیرنویس فارسی داره؟» — does it have Persian subtitles?
- «زیرنویس قسمت ۵ فصل ۲» — subtitles for season 2 episode 5.

## Flow

1. Search by title (+ year when he gives it) — match the exact release, same title, same year, same edition. A series needs season + episode; without them a season pack is refused as ambiguous, never guessed.
2. Show the candidates (release name + downloads) and let him pick — or take the `pick` number he gave.
3. Download → unzip → verify the SRT parses on disk → deliver the file. A file that does not parse is refused, never delivered.
4. If the search finds nothing, say so plainly with what was tried (title, year, language) — never invent subtitle text.

## Rules

- Match subtitles to the exact release — same title, same year, same edition — never attach a subtitle to the wrong cut.
- Never invent numbers — quote the exact cue count, line count, and byte size from the real file on disk.
- If no Persian subtitle exists anywhere, say so plainly — never invent subtitle text.
- The SubSource language slug for Persian (`persian`) comes from secondary implementations, not a live call yet: if a language-filtered list is empty, the client retries once unfiltered and filters by language itself, so a wrong slug cannot silently return "nothing found". The first live run with the real key must confirm the slug and the JSON field names — the client parses several field-name aliases and refuses rather than guessing.
- This skill is for his personal subtitles only — it never touches the Family Night archive or channel data, which stays with Muse.
