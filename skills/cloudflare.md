---
name: cloudflare
description: Build, deploy and manage Cloudflare Workers, read logs, and work with KV — on Alireza's Cloudflare accounts, only when he names the account.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch H, verified 2026-11-24); size matches the box-verified byte count (1895 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Cloudflare

Use when Alireza asks to build, deploy, check or fix something on Cloudflare — a Worker, a Pages site, KV, or logs.

## Tools

- wrangler CLI: `wrangler --version` (install: `npm install -g wrangler`).
- curl for the Cloudflare API: `curl --version`.
- The `cf.py` helper lives in Muse's workspace, not on this box — use wrangler or the API directly.

## What it can do

- Workers: create a Worker from a local file, deploy with `wrangler deploy`, check the live URL with curl, read recent logs with `wrangler tail`.
- KV: list namespaces, read/write keys, check a value is live.
- Pages: check deploy status and the live URL.
- Before any deploy: re-fetch the LIVE code first and verify the base is current — never deploy from a stale local copy.
- After a deploy: verify with a live fetch (HTTP status + a real response), and report the exact version/commit that went live.

## Rules

- Keys and tokens go into the server ONLY by him, pasted in the console himself — never in chat, never in a file I write, never in a message.
- Production deploys need him naming the account first (same rule as Muse). Never deploy to any Cloudflare account without his explicit account pick.
- Never deploy from an unverified base — the Family Night stale-base disaster is why: always re-fetch live code and check the markers before deploying.
- Never delete or destroy anything (Worker, KV namespace, Pages project, DNS record) without asking him first.
- Never invent numbers — quote the exact output of wrangler/curl (status codes, versions, counts).
- If a deploy fails, report the exact error and stop — do not retry a deploy that already partially landed without checking what is live first.
