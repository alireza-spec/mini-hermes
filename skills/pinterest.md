---
name: pinterest
description: Work with Pinterest for Alireza — search pins and boards, read pins, and download images or videos he asks for.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch W, verified 2026-11-24); size matches the box-verified byte count (1213 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Pinterest

Use when Alireza asks about Pinterest — find a pin or board, read a pin, or download an image or video.

## Tools

- yt-dlp to download a video or image from a pin: `yt-dlp --version` (install: `pip install yt-dlp`).
- curl to fetch a public pin page: `curl --version` (install: `sudo apt install curl`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search Pinterest by keyword and show the real matching pins.
- Read a pin: title, description, author, board, and the real link.
- Read a board: name, description, and its pins with real dates.
- Download an image or video from a pin in the quality Alireza asked for.
- Save a pin to a board only when Alireza asks for it.

## Rules

- Show the real search results before downloading anything — never guess a pin.
- Change Pinterest state only when Alireza asks for it — reads never change anything.
- Report the exact file path and size from the real file.
- Never invent numbers — quote the exact counts and dates from the real output.
