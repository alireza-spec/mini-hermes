---
name: deploy-platforms
description: Deploy, run, fix and manage projects on Vercel, Netlify, Supabase, Railway, Render, Fly.io and Heroku — deploys, env vars, databases, storage, edge/serverless functions, build-error diagnosis.
source: new skill written on this VM 2026-12-02 (Mini-Hermes DEPLOY-PLATFORMS section, user order 2026-12-02 00:21: "ورسل نتلیفای سوپابیس و دیگر ابزار های مشابه هم بتونه اجرا کنه"). No original-box counterpart. Executor is deploy-platforms.js (REST/GraphQL clients, node built-ins only, stubbed-fetch verified locally); Supabase CLI was already prepared by the tool-list worker in scripts/install-extra-tools.sh — not duplicated here.
status: new-draft
---

# Deploy Platforms — Vercel, Netlify, Supabase, Railway, Render, Fly.io, Heroku

Use when Alireza asks to deploy a site or app, run or fix a deploy, set an
environment variable, create a database, upload to storage, deploy an edge
function, check a deploy's status, or read a build error — on any of these
platforms. Cloudflare Workers/Pages and GitHub deploys are NOT here — they
live in the `cloudflare` and `website-launch-hosting` skills.

## The three rules that never bend

1. **Token first, work second.** Every platform needs its own token, from
   the environment (`VERCEL_TOKEN`, `NETLIFY_TOKEN`, `SUPABASE_ACCESS_TOKEN`,
   `RAILWAY_TOKEN`, `RENDER_API_KEY`, `FLY_API_TOKEN`, `HEROKU_API_KEY`) or
   from the bot-DM credential intake (one-time, memory-only, via
   `credential-setup`). If there is no token, say plainly which one is
   missing and where it comes from — never fake a deploy, never guess a
   token, never write a token into a file, a log, or a message.
2. **Approval before anything that changes or spends.** Every create /
   deploy / env-var change / delete proposes first (تایید / لغو) and runs
   only on his tap. Read-only checks (list, status, logs) need no approval.
3. **A deploy counts only when it is live.** The proof is the platform API
   answering with a deployment object AND a real fetch of the live URL
   returning HTTP 200. "Queued" or "building" is reported as queued or
   building — never as "deployed".

## Where the token comes from (per platform)

| Platform | Token | Where he gets it |
|---|---|---|
| Vercel | `VERCEL_TOKEN` | vercel.com/account/tokens |
| Netlify | `NETLIFY_TOKEN` | app.netlify.com/user/applications → Personal access tokens (env vars also need the account id — `netlifyListAccounts`) |
| Supabase | `SUPABASE_ACCESS_TOKEN` (Management API, prefix `sbp_`) | supabase.com/dashboard/account/tokens. The per-project data API is separate: `SUPABASE_URL` + `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` (see the `supabase` skill) |
| Railway | `RAILWAY_TOKEN` (account-level, not project-scoped) | railway.app/account/tokens |
| Render | `RENDER_API_KEY` (+ `RENDER_OWNER_ID` / workspace id) | dashboard.render.com → Account Settings → API Keys |
| Fly.io | `FLY_API_TOKEN` | fly.io/dashboard → Tokens, or `fly tokens create` |
| Heroku | `HEROKU_API_KEY` | dashboard.heroku.com/account → API Key — needs a verified credit card first |

## Free tiers — the honest picture

- **Vercel Hobby** — free: `*.vercel.app`, unlimited deploys, 100 GB
  bandwidth/month. **Netlify Starter** — free: `*.netlify.app`, 100 GB
  bandwidth/month, 300 build minutes/month. **Supabase Free** — free: one
  Postgres project, 500 MB database, 1 GB storage, 50k monthly users.
- **Railway** — no permanent free tier: $5 trial credit, then
  pay-as-you-go. **Render** — static sites free; a free web service
  CANNOT be created via the API (Render's own rule — dashboard only),
  paid web service from $7/month; free web services sleep after inactivity.
- **Fly.io** — free allowance: 3 small shared-CPU machines, 160 GB
  bandwidth, 3 GB volume — needs a card on file and overage can cost.
- **Heroku** — NO free tier since November 2022; cheapest Eco dyno
  $5/month, Postgres from ~$5/month, verified card required for anything.

## What each platform is for (pick before deploying)

- **Static site / landing page (HTML, Vite build output):** Vercel or
  Netlify — both deploy from local files for real.
- **Node/Python API or full-stack app with a repo:** Railway or Render
  (deploy from the GitHub repo) or Fly.io (Docker image / flyctl).
- **Postgres + Auth + Storage + Edge Functions:** Supabase.
- **A Telegram bot or worker that must stay up 24/7:** Railway or Fly.io
  (always-on machine); Vercel/Netlify serverless functions sleep between
  calls and are wrong for a polling bot.
- **Anything already on Cloudflare:** keep it on Cloudflare
  (`cloudflare` skill) — do not move it to these platforms unasked.

## Deploy flows

### Vercel — from local files or from Git

1. Small text files (each ≤ 1 MB, total ≤ 2 MB): `deployFromDir('vercel',
   dir, { name })` — files are inlined in the API call, no CLI needed.
   Binary files or anything bigger: use `gitSource` (`{ type: 'github',
   repo: 'user/repo', ref: 'main' }`) or the Vercel CLI
   (`vercel deploy`).
2. Poll with `vercelWaitReady(id)` until `readyState` is READY, then
   fetch the live URL (`verifyLiveUrl`) — only then report it live.
3. Env vars: `vercelSetEnvVar(projectId, key, value)` — applies to the
   NEXT deploy; redeploy after changing one.
4. Logs: `vercelDeploymentLogs(id)` — the platform's own build events.

### Netlify — from a local directory (file-digest method, no zip needed)

1. `netlifyCreateSite(name)` once — the name becomes
   `https://<name>.netlify.app` (must be globally unique; if taken,
   Netlify renames it — use exactly the URL the API returns).
2. `netlifyDeployDir(siteId, dir)` — needs `index.html` at the folder
   root. The bot hashes every file (SHA1), sends the manifest, uploads
   only the files Netlify does not already have, then polls until the
   deploy state is `ready`, then fetches the live URL.
3. Env vars: `netlifySetEnvVar(accountId, key, value, { siteId })` —
   body is an array with per-context `values`; a flat `{key, value}`
   body is WRONG for this API. Changing a var does NOT rebuild — trigger
   a fresh deploy afterwards.

### Supabase — projects, SQL, functions, secrets, storage

- Account level (Management API, PAT): `supabaseMgmtListProjects`,
  `supabaseMgmtCreateProject` (needs organization id from
  `supabaseMgmtListOrganizations`; the database password is generated
  and shown ONCE — tell him to save it), `supabaseMgmtRunQuery`
  (read queries run directly; write queries need his approval first and
  the exact SQL is shown in the proposal), `supabaseMgmtListFunctions`,
  `supabaseMgmtListSecrets` / `supabaseMgmtSetSecret` (names only are
  ever listed back — values are never returned by the API).
- Edge functions: `supabaseDeployFunction(ref, slug, dir)` runs the
  Supabase CLI (`supabase functions deploy`) — the CLI is already
  prepared by `scripts/install-extra-tools.sh`. Without the CLI it
  refuses plainly; it never pretends the deploy happened.
- Data + storage (per-project keys, `cloud.js`): `supabaseQuery` /
  `supabaseInsert` on tables, `supabaseListBuckets` /
  `supabaseCreateBucket` on Storage. Only work on the project he names.

### Railway — GraphQL API (no CLI needed for most work)

1. `railwayListWorkspaces` → teamId (workspace id). `projectCreate`
   REQUIRES teamId, and Railway allows at most 1 project per 30 seconds.
2. `railwayCreateService(projectId, { name, repo, branch })` for a
   GitHub repo (auto-deploys on push) or `{ name, image }` for a Docker
   image. A service from a repo needs the Railway GitHub App installed
   on that repo.
3. Env vars: `railwaySetEnvVar(projectId, environmentId, serviceId,
   name, value, { skipDeploys })` — every var change queues a redeploy
   by default; use `skipDeploys: true` when setting several, then one
   `railwayTriggerDeploy`. Wait 1 second between var writes (rate limit).
4. Postgres: `railwayCreatePostgres(projectId, environmentId)` — image
   `postgres:16`, password generated and shown once. WARNING: no volume
   is attached by the API call, so data does NOT survive a redeploy —
   attach a volume in the dashboard (`/var/lib/postgresql/data`).
5. Status: `railwayListDeployments(serviceId, environmentId)`.

### Render — REST API

1. `renderListOwners` → ownerId (workspace id).
2. Static site (free via API): `renderCreateService({ type:
   'static_site', name, ownerId, repo, branch, buildCommand,
   publishPath })`. Web service: same call with `type: 'web_service'`
   and `planType: 'starter'` ($7/month) — `planType: 'free'` is REFUSED
   by the API; say so plainly and offer the dashboard route instead.
3. Redeploy: `renderTriggerDeploy(serviceId)` (optionally a specific
   `commitId`); status: `renderListDeploys` / `renderGetDeploy`
   (`live` / `build_failed` / `update_failed`).
4. Env vars: `renderSetEnvVars(serviceId, [{key, value}])` — then a
   fresh deploy for them to take effect.
5. Postgres: `renderCreatePostgres({ name, ownerId, plan: 'free' })`;
   connection string via `GET /v1/postgres/{id}/connection-info` after
   it becomes available.

### Fly.io — Machines API + GraphQL

1. `flyCreateApp(appName, orgSlug)` (org slug is usually `personal`),
   then `flyCreateMachine(appName, { image, region, port })` — the API
   runs a machine from an EXISTING Docker image; it cannot build from
   source. For a build from source, `flyCliDeploy(dir, appName)` runs
   `flyctl deploy` (needs `fly.toml` in the folder and the flyctl CLI
   from `scripts/install-deploy-tools.sh`).
2. Public IP: `flyAllocateIp(appName, 'v4' | 'v6')` (GraphQL
   `allocateIpAddress`). Secrets: `flySetSecrets(appName, { KEY:
   value })` (GraphQL `setSecrets`) — machines restart with the new
   values.
3. Free allowance is 3 small shared machines — a fourth machine or a
   bigger size costs; say so before creating it.

### Heroku — Platform API v3

1. No free tier: say the cost before anything (Eco dyno $5/month).
   Every call sends `Accept: application/vnd.heroku+json; version=3`.
2. `herokuCreateApp(name)`, then `herokuDeployDir(app, dir)` — builds a
   tarball, uploads it via the `/sources` put_url, creates a build from
   the get_url, polls until `succeeded`, then fetches the live
   `web_url`.
3. Config vars: `herokuGetConfigVars` (keys only) /
   `herokuSetConfigVars` (PATCH — setting a var restarts the app).
   Dynos: `herokuListDynos`, `herokuRestartDyno` (DELETE on a dyno =
   restart in Heroku).

## Fixing a failed deploy — the diagnosis flow

1. **Get the platform's own log, never guess.** Vercel:
   `vercelDeploymentLogs(id)`. Netlify: Site → Deploys → Deploy log.
   Railway: service → Deployments → View logs. Render: service →
   Logs. Fly.io: `fly logs -a <app>`. Heroku: `heroku logs --tail`.
   Supabase: dashboard → Edge Functions → Logs.
2. **Run `diagnoseDeployError(platform, target, { logText })`.** It
   matches the log against known causes and returns the cause + the fix:
   - `Cannot find module` / `MODULE_NOT_FOUND` → missing dependency or
     wrong import path — check `package.json` and the real file name.
   - Build command / script not found → the `package.json` script name
     must match exactly.
   - Missing env var (`process.env.X` undefined) → set it with the
     platform's set-env-var call, then redeploy.
   - Out of memory / heap → lighten the build or take a bigger plan;
     the free tier's RAM cap is the usual cause.
   - `EADDRINUSE` → the app must listen on `process.env.PORT`, never a
     hard-coded port.
   - 401 / invalid token → the token expired or lacks scope; refresh it.
   - Timeout → make the build faster (dependency cache, drop a heavy
     step) or check the plan's time limit.
   - Framework not detected → set the framework explicitly
     (`vercel.json` / `netlify.toml` / project settings).
3. **Fix, then redeploy, then verify live again.** If the log matches
   nothing known, say so plainly, show the last 15 lines, and ask for
   the full log — never invent a cause.
4. A fix that changes code goes through the normal build path
   (`build.js` patch + verify) before the redeploy; a fix that changes
   config (env var, build command, framework) goes through the
   platform's own call above.

## CLIs (optional — the API is the main route)

`scripts/install-deploy-tools.sh` installs: Vercel CLI, Netlify CLI,
Railway CLI, flyctl. Supabase CLI was already prepared by
`scripts/install-extra-tools.sh` (do not install it twice). Render and
Heroku have NO CLI installed on purpose: Render's API covers everything
the bot needs, and the Heroku CLI is ~200 MB+ of download for a
platform with no free tier — the API route is used instead.
`cliStatus()` reports which CLIs are actually present on the box.

## Rules

- Only work on the project/site/app he names. Never touch a production
  deployment without his explicit OK, and never delete a project, site,
  or database without asking first.
- Never invent a URL, a deploy id, or a status — quote the exact API
  response (ids, states, the returned URL).
- If a deploy fails, report the platform's exact error and stop — do not
  retry a deploy that already partially ran without checking what
  changed first.
- Database passwords and tokens generated during a task are shown once
  and never stored by the bot; tell him to save them.
- A platform the bot cannot reach from the codespace (network block,
  403 from a datacenter IP) is reported as unreachable with the exact
  error — the phone/dashboard route is then the honest fallback.
