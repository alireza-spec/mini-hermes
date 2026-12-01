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

## Mastery extension (Mini-Hermes v6.5, 2026-12-02 — cloudflare.js)

The old text above stays true. The client is now `cloudflare.js` (full API client, node built-ins only), wired through the `cloudflare` skill. Every section below is real, not a stub.

### Auth (in order)

1. Env — `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` (Codespaces secrets).
2. The shared DM store — labels `cloudflare-token` / `cloudflare-account-id` (pasted in the bot's DM via `/addkey`, see `dm-credentials`).
3. Nothing else. No token from chat, no token from a log. Without both, the client refuses plainly and names exactly what is missing and where it goes.

### Approval gate (user order 2026-12-02 00:20)

NOTHING consequential runs without his explicit approval. Every deploy, Worker create/update/replace, D1/KV write, secret/variable set, route change, Pages deploy, or account change proposes first through the ONE shared store (temp-approval.js, 5-minute expiry, single-use) with a تایید / لغو card and runs only on his tap — or when he says it ("انجام بده" consumes the same proposal). One approval = one run, no second confirmation round, no re-asking. Read-only reads and drafts need no approval. The dispatcher returns a proposal (`needsApproval`, `proposalText`, `confirmDetail`, `executeArgs`); the confirmed re-run carries `approved:true` + `approvalId` (or `confirmed:true` with the record found by kind + target).

### Workers

- List / settings / readback / versions / delete. Readback extracts the script from the MULTIPART body BEFORE any md5/lines comparison (cf.py lesson — an md5 over raw multipart is wrong).
- Deploy (`deploy`): syntax check with `node --check` FIRST (exact node error on failure); re-fetch the LIVE code first and refuse to redeploy byte-identical code; PUT multipart (metadata + `worker.js` module part, bindings for vars/KV/D1/R2/AI, cron triggers); enable workers.dev subdomain with POST (PUT answers 10405); verify with a live fetch of `https://<name>.<subdomain>.workers.dev/`. The result is proof (API result + live fetch) or an honest failure — never "deployed" on a PUT alone.
- Fresh Workers have workers.dev DISABLED until the subdomain POST — a 1042 on the live URL means that step was missed.
- Variables are plain_text bindings set at deploy time; secrets go through the Bulk Secrets API (PATCH secrets-bulk) — values never appear in any result or log.

### D1

List / create / get / delete; query with `{ sql, params }` (bound `?` params, never string interpolation). Limits: 100,000 bytes per statement, 100 params, 30 s, 10 GB paid / 500 MB free. SELECT is a read (no approval); INSERT/UPDATE/DELETE/CREATE/DROP are gated.

### KV

Namespaces (list/create/delete), keys (list, prefix filter), values (get/put/delete, 25 MB max per value). Put/delete are gated.

### Workers AI

List models (`ai/models/search`, filter by task/search); run (`ai/run/<model>`, `{prompt}` or `{messages}`). Model names come from the live list, never a hand-written list.

### Pages

List projects / deployments via the API. DEPLOY IS WRANGLER ONLY (`npx wrangler pages deploy <dir> --project-name <name> --branch main`, token via child env only, output scrubbed of the token). Hand-built REST multipart Direct Uploads land an EMPTY deployment (proven 2026-11-27) — there is no REST deploy path. Wrangler: package 9.2 MB unpacked (v4.170.0), full tree ~100 MB (DISK_BUDGET.md); deploy refuses when wrangler is absent or disk free < 8 GB. Live proof is a fetch of `https://<project>.pages.dev/`.

### R2

List / create / delete buckets via the API. Object upload/download goes through the S3-compatible API, not this REST surface — say so when asked.

### Routes / custom domains / webhooks

Zone routes (list/create/delete), custom hostnames, alerting webhook destinations (list/create/delete; types: datadog, discord, feishu, gchat, generic, opsgenie, slack, splunk). A webhook-receiver Worker template is built in (`webhookReceiverTemplate`, optional `cf-webhook-auth` secret check) and deployable with the deploy action.

### Account flows

- Token: `token` action — how to make a token (dashboard → API Tokens, Custom token with Workers Scripts:Edit, KV, D1, AI, Pages, R2, Zone:Read, Account Settings:Read) and give it via `/addkey cloudflare-token` in the DM, or Codespaces secrets. Never in Muse chat.
- Signup: `signup` — creates a temp email through the temp-email module (REUSED, not duplicated), gives the dash.cloudflare.com/sign-up link, and the bot watches the inbox; `signup-code <address>` reads the verification code when it arrives. The form itself needs a browser (captcha possible) — the bot says so plainly.
- Login: `login <email>` — password comes ONLY from the transient DM intake (one read, never stored); login runs in the headless browser when available, else refuses plainly and points at the token route. Cloudflare has no password API — never invent a login endpoint. Captcha/2FA stops the flow and hands it to him.

### Error diagnosis

Every API error is parsed (code + message + HTTP status) and mapped only for codes verified against the docs/live runs (10000 auth, 10001 token, 10079 migration tag, 10405 wrong method, 7400/7404 D1, 7000/7001 Workers); anything else is reported verbatim with its code — never a guessed explanation. 403 names the missing permission; 429 says to wait; 404 names what was not found.
