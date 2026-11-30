---
name: other-social
description: Work with other social networks for Alireza — search posts, read profiles, and download media he asks for.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch W, verified 2026-11-24); size matches the box-verified byte count (1240 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Other Social

Use when Alireza asks about a social network with no dedicated skill — Threads, Reddit, Facebook, or any other.

## Tools

- yt-dlp to download media from a public post: `yt-dlp --version` (install: `pip install yt-dlp`).
- curl to fetch a public post page: `curl --version` (install: `sudo apt install curl`).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search the network by keyword and show the real matching posts.
- Read a post: text, author, date, likes, and replies.
- Read a profile: bio, follower count, and recent posts with real dates.
- Download a photo or video from a public post, as Alireza asked.
- Follow a thread and report each post in order.

## Rules

- Say which network the result came from — never mix results from different networks.
- Show the real search results before downloading anything — never guess a post.
- Change social state only when Alireza asks for it — reads never change anything.
- Never invent numbers — quote the exact likes, counts, and dates from the real output.
