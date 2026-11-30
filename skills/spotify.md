---
name: spotify
description: Work with Spotify for Alireza — search tracks, albums, and playlists, and download audio he asks for.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch W, verified 2026-11-24); size matches the box-verified byte count (1239 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Spotify

Use when Alireza asks about Spotify — find a track, album, or playlist, or download audio he asks for.

## Tools

- spotdl to search Spotify and download audio: `spotdl --version` (install: `pip install spotdl`).
- ffmpeg to convert or trim audio: `ffmpeg -version` (install: `sudo apt install ffmpeg`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search Spotify by track, artist, or album and show the real matching results.
- Read a track: title, artist, album, duration, and release date.
- Read a playlist: name, owner, and its tracks with real durations.
- Download a track, album, or playlist as audio, one file at a time, and report each file.
- List an artist latest releases with their real release dates.

## Rules

- Show the real search results before downloading anything — never guess a track.
- Download only what Alireza asked for, in the quality he asked for.
- Report the exact file path, size, and duration from the real file.
- Never invent numbers — quote the exact durations and dates from the real output.
