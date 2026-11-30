---
name: x-twitter
description: Work with X (Twitter) for Alireza — search posts and accounts, read profiles, and download videos he asks for.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch W, verified 2026-11-24); size matches the box-verified byte count (1219 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# X (Twitter)

Use when Alireza asks about X or Twitter — find a post or account, read a profile, or download a video.

## Tools

- yt-dlp to download a video from an X post: `yt-dlp --version` (install: `pip install yt-dlp`).
- curl to fetch a public post page: `curl --version` (install: `sudo apt install curl`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search X by keyword or hashtag and show the real matching posts.
- Read a post: text, author, date, likes, reposts, and replies.
- Read a profile: bio, follower count, and recent posts with real dates.
- Download a video from an X post in the quality Alireza asked for.
- Follow a thread and report each post in order.

## Rules

- Show the real search results before downloading anything — never guess a post.
- Change X state only when Alireza asks for it — reads never change anything.
- Report the exact file path, size, and duration from the real file.
- Never invent numbers — quote the exact likes, reposts, and dates from the real output.
