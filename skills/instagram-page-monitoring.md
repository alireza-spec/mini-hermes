---
name: instagram-page-monitoring
description: Watch an Instagram page over time for Alireza — new posts, new stories, and follower changes, reported only when something really changed.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch T, verified 2026-11-24); size matches the box-verified byte count (1389 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Instagram Page Monitoring

Use when Alireza asks to keep an eye on an Instagram page — check it again later and report only the real changes.

## Tools

- instagram-cli to read a profile and its recent posts: `/opt/hatch/bin/instagram-cli --help` (account must be linked through Meta Accounts Center first).
- date to stamp each check: `date "+%Y-%m-%d %H:%M"`.

## What it can do

- Read a page profile: bio, follower count, following count, and post count.
- List the newest posts with their real dates and captions.
- Compare with the last recorded check and list only what is new or changed.
- Keep a small record of the last check so the next check can compare against it.
- Report a new post, a bio change, or a follower-count change with the real numbers.

## Rules

- Read only — never follow, unfollow, like, or comment while monitoring.
- Report only changes seen in the real output — never guess a change or a number.
- If the page is private or unreachable, say so plainly and stop the check.
- Record the check date and the numbers seen, so the next run compares against real data.
- Never invent numbers — quote the exact follower counts and dates from the real output.
