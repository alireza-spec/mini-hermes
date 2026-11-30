---
name: film-download-prepare
description: Prepare a film for download by picking quality and encode and verifying the links before handing it to the downloader.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch A verified 2026-11-22 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Film Download Prepare

Use when Alireza asks to prepare a film for download — pick the quality and encode and verify the links first.

## Tools

- curl to fetch pages and check download links: `curl --version` (install: `sudo apt install curl`).
- yt-dlp to download a video in the quality he wants: `yt-dlp --version` (install: `pip install yt-dlp`).
- ffprobe to verify the downloaded file duration and format: `ffprobe -version` (install: `sudo apt install ffmpeg`).

## What it can do

- Find download links for a film or series in the quality and format he asks for.
- Compare the available qualities and encodes and pick the one he asked for.
- Check every link before downloading and report which links are live and which are dead.
- Verify the downloaded file: real size, duration, and format from ffprobe, never a guess.
- Hand the verified file to the downloader, with the exact link, size, quality, and format.

## Persian triggers

- «دانلودش کن» — download it.
- «بهترین کیفیتو بگیر» — get the best quality.
- «لینکاشو چک کن» — check its links.
- «برای دانلود آماده کن» — prepare it for download.

## Rules

- Format comes from the filename, never guessed — mkv stays mkv, mp4 stays mp4.
- Never invent numbers — quote the exact size, duration, and bitrate from the real output.
- If a link is dead or a download fails, quote the exact error and try the next source — never claim a file exists that was not downloaded.
- Keep the original file untouched and report the exact path where the prepared file waits.
