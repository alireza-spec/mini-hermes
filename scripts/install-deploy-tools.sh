#!/bin/bash
# install-deploy-tools.sh — Mini-Hermes: deploy-platform CLIs for the
# DEPLOY-PLATFORMS section (user order 2026-12-02 00:21: Vercel, Netlify,
# Supabase and similar tools must be runnable by the bot).
#
# This script installs ONLY what is NOT already installed elsewhere:
# - Supabase CLI is ALREADY prepared by scripts/install-extra-tools.sh
#   (~80 MB, `npm install -g supabase`) — it is checked here, never
#   re-installed, never duplicated.
# - wrangler + gh CLI are already in .devcontainer/setup-media-tools.sh.
# - Do NOT edit install-extra-tools.sh or setup-media-tools.sh — other
#   workers own those.
# Run AFTER setup-media-tools.sh and install-extra-tools.sh:
#   bash scripts/install-deploy-tools.sh
#
# Rules (same as the other install scripts):
# - Idempotent: npm install -g / curl installers are safe to re-run;
#   every section tolerates failure and reports it by name.
# - NEVER abort on one tool: a failed tool is reported; the bot refuses
#   plainly for it instead of faking it.
# - NO keys, tokens, logins or accounts are wired here. Tools that need
#   one are installed only; the token comes from the user through the
#   bot's own credential intake (credential.js / secrets.js) or env.
# - NO tool is started as a service here. No deploys happen here.
# - Disk: base ~3.4 GB + extra-tools ~1.3-6.6 GB + this script's CLIs.
#   The df before/after lines at the end are the ground truth; the
#   guard is >= ~8 GB free on the 32 GB disk afterwards. If the guard
#   fails, the API-only route (deploy-platforms.js, zero CLI disk) is
#   already the main path — the CLIs are optional convenience.
# - Sizes below: npm tarball sizes measured 2026-12-02 via
#   `npm view <pkg> dist.unpackedSize` on this VM (vercel 723,538 B,
#   netlify-cli 1,332,598 B, @railway/cli 46,739 B, heroku 2,517,704 B);
#   the installed size with dependencies is larger and is printed by
#   the per-tool `du` lines at the end of this script. flyctl is a
#   single Go binary (~50 MB) from the official installer.
set -u

SUDO=""
if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
  SUDO="sudo"
fi

echo "=== disk before ==="
df -h / | tail -1

echo "=== (1) Vercel CLI: npm tarball ~0.7 MB, installed with deps ~120 MB est. ==="
# `vercel` — deploy from a local dir, `vercel --token $VERCEL_TOKEN`.
# The bot's main route is the REST API (deploy-platforms.js); the CLI is
# for binary/large files the API cannot inline and for `vercel env`.
npm install -g --no-audit --no-fund vercel \
  || echo "VERCEL-CLI: npm install failed — Vercel deploys use the REST API only"

echo "=== (2) Netlify CLI: npm tarball ~1.3 MB, installed with deps ~250 MB est. ==="
# `netlify` — `netlify deploy`, `netlify env:set`, `netlify functions`.
# The bot's main route is the REST API file-digest deploy
# (deploy-platforms.js, pure Node, no zip needed); the CLI is for
# functions deploys and local dev serving.
npm install -g --no-audit --no-fund netlify-cli \
  || echo "NETLIFY-CLI: npm install failed — Netlify deploys use the REST API only"

echo "=== (3) Railway CLI: npm tarball ~0.05 MB (binary downloader), installed ~35 MB est. ==="
# `@railway/cli` — `railway up` (deploy current dir), `railway logs`,
# `railway variable set`. Headless auth is via RAILWAY_TOKEN env (the
# CLI v4+ has no --token login flag). The bot's main route is the
# GraphQL API (deploy-platforms.js); the CLI is for `railway up` from a
# local directory, which the API cannot do.
npm install -g --no-audit --no-fund @railway/cli \
  || echo "RAILWAY-CLI: npm install failed — Railway work uses the GraphQL API only"

echo "=== (4) flyctl: single Go binary ~50 MB (official installer) ==="
# `fly` — `fly deploy` (build from source + push + release),
# `fly logs`, `fly ssh console`. The bot's main route is the Machines
# API + GraphQL (deploy-platforms.js) for app/machine/IP/secrets work;
# the CLI is the only route for a build-from-source deploy.
if ! command -v fly >/dev/null 2>&1; then
  curl -L https://fly.io/install.sh | sh \
    || echo "FLYCTL: install failed — Fly.io work uses the Machines API only (existing image)"
else
  echo "FLYCTL: already installed ($(fly version 2>/dev/null | head -1))"
fi

echo "=== (5) Supabase CLI: ALREADY prepared by install-extra-tools.sh (~80 MB) — check only, never reinstall ==="
if command -v supabase >/dev/null 2>&1; then
  echo "SUPABASE-CLI: already installed ($(supabase --version 2>/dev/null | head -1))"
else
  echo "SUPABASE-CLI: NOT found — run scripts/install-extra-tools.sh first (it installs supabase); this script does not duplicate it"
fi

echo "=== (6) DELIBERATELY NOT installed ==="
# Render CLI: Go binary release (~20 MB) — skipped on purpose. The
# Render REST API (deploy-platforms.js) covers everything the bot
# needs (services, deploys, env vars, Postgres); the CLI adds nothing
# except SSH/psql convenience. If ever wanted:
#   curl -fsSL https://github.com/render-oss/render-cli/releases — pick
#   the linux amd64 tarball for the installed version.
# Heroku CLI: npm tarball ~2.5 MB but downloads a ~200 MB+ standalone
# CLI on install. Skipped on purpose: Heroku has no free tier since
# Nov 2022 (Eco dyno $5/month, card required), so the bot's Heroku work
# is API-only (deploy-platforms.js). Installing 200 MB for a paid-only
# platform fails the disk guard's spirit; revisit if he pays for Heroku.
echo "RENDER-CLI: skipped by design — Render API covers it (see comment above)"
echo "HEROKU-CLI: skipped by design — ~200 MB+ download for a paid-only platform; Heroku API covers it (see comment above)"

echo "=== verify: presence + version of every deploy tool ==="
for t in vercel netlify supabase railway fly; do
  if command -v "$t" >/dev/null 2>&1; then echo "  ok - $t ($($t --version 2>&1 | head -1 | cut -c1-80))"; else echo "  MISSING - $t"; fi
done

echo "=== installed sizes (npm global root) ==="
NPM_ROOT="$(npm root -g 2>/dev/null || echo "$HOME/.npm-global/lib/node_modules")"
for p in vercel netlify-cli @railway/cli supabase; do
  if [ -d "$NPM_ROOT/$p" ]; then du -sh "$NPM_ROOT/$p" 2>/dev/null | sed "s|^|  $p: |"; else echo "  $p: not in $NPM_ROOT"; fi
done
if command -v fly >/dev/null 2>&1; then du -sh "$(command -v fly)" 2>/dev/null | sed 's|^|  flyctl binary: |'; fi

echo "=== cleanup (npm cache only — keeps disk honest) ==="
npm cache clean --force 2>/dev/null || true
echo "=== disk after ==="
df -h / | tail -1
echo "=== DONE: deploy tools install attempted (see MISSING lines above for anything that failed) ==="
