---
name: instagram-engagement-reading
description: Read Instagram engagement for Alireza — likes, comments, likers, and insights, with the real metric names and the real numbers.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch U, verified 2026-11-24); size matches the box-verified byte count (1503 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Instagram Engagement Reading

Use when Alireza asks how a post or an account is doing on Instagram — read the real engagement and report it plainly.

## Tools

- instagram-cli to read likers, comments, and account insights: `/opt/hatch/bin/instagram-cli --help` (account must be linked through Meta Accounts Center first).
- jq to read JSON output: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Read the likers and the comments of a post, with the real counts.
- Read account insights: Views and Accounts reached, with their documented display names.
- List the top posts by real likes and comments over a period Alireza names.
- Compare two posts or two periods with the real numbers side by side.
- Summarise what the numbers say, without adding a number that was not measured.

## Rules

- Use the documented display names for metrics — Views, Accounts reached — and never use the word reach in user-facing output.
- Read only — never like, comment, or follow while reading engagement.
- On a 429 stop all Instagram calls for the task and report what was done and what remains.
- If a metric has no documented display name, leave it out instead of naming it yourself.
- Never invent numbers — quote the exact likes, comments, Views, and Accounts reached from the real output.
