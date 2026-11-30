---
name: instagram
description: Work with Instagram for Alireza — search accounts, read profiles and posts, and manage his own posts and comments.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch S, verified 2026-11-24); size matches the box-verified byte count (1580 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Instagram

Use when Alireza asks about Instagram — find an account or a post, read a profile, or work with his own posts.

## Tools

- instagram-cli to search accounts and read profiles, posts, comments, likers, stories, feeds, saved items and insights: `/opt/hatch/bin/instagram-cli --help` (account must be linked through Meta Accounts Center first).
- instagram-cli accounts to list the linked accounts and get the account id: `/opt/hatch/bin/instagram-cli accounts`.
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Search Instagram accounts by name or username and show the real profile.
- Read a profile, its bio, follower count, and recent posts with real dates.
- Read a post or reel: caption, likes, comments, and the real link.
- Read stories and saved items from the linked account.
- Publish or schedule a story or a feed post only when Alireza asks for it.
- Reply to a comment on his own post, or edit the caption of his own post.

## Rules

- Every command except accounts needs --account-id: use the account id from the accounts list, never another person id as the account id.
- Change Instagram state only when Alireza asks for it — reads never change anything.
- On a 429 stop all Instagram calls for the task and report what was done and what remains.
- Never invent numbers — quote the exact follower counts, likes, and dates from the real output.
