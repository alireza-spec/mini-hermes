---
name: github
description: Full GitHub mastery — account, login, repos, branches, commits, pushes, PRs, issues, Actions, Pages, secrets, releases, search — for building sites and apps and bringing them live, only on the repo and branch he names, and only with his approval for anything consequential.
source: rewritten 2026-12-02 for Mini-Hermes v6 GITHUB-MASTERY (user order 00:19); executor is github.js (full REST client, stubbed-fetch + live public-read verified locally). Replaces the batch-H draft (git/gh CLI only).
status: wired
---

# GitHub — full mastery

Use when Alireza asks for anything GitHub: make an account, log in,
create a repo, change files, push, open a PR or issue, check Actions,
publish Pages, set a secret, make a release, search code — or bring a
site/app live through GitHub.

## The client

`github.js` — full REST client for api.github.com, Node built-ins
only, no installs. Every op is reachable through the dispatcher:
`/skill github action=<name> ...` (see the action list below).
Read-only reads need no approval. Every write proposes first and
runs only on his تایید tap — see "Approval gate".

## Token — where it comes from (never a value in chat, a file, a log)

Order:
1. `GITHUB_TOKEN` env — Codespaces secret (preferred).
2. The bot's own DM credential intake (shared module, allowlisted
   DM-only, `secrets.local.json` chmod 600, label-only
   confirmation): he pastes the token in the bot's private chat —
   `توکن github-token: <توکن>` — and the bot answers only
   «توکن گیت‌هاب ذخیره شد» and never shows the value. He never
   gives tokens/passwords in Muse chat; the bot's DM is the safe
   channel. `github.js` reads the store (label `github-token`,
   also `github` / `GITHUB_TOKEN`) and caches it in process memory
   only — a restart wipes it.
3. Nothing: public read-only calls still work without a token
   (60 requests/hour); every write refuses plainly with
   `needsToken` and says exactly what is missing and where it goes
   — never fakes a GitHub result.

Check it any time: `action=token-status` — answers only
`hasToken` + source (`env` / `dm-secrets` / `none`), never a value.

## Approval gate (user order 2026-12-02 00:20 — governing gate)

NOTHING consequential happens without his own permission and his
own confirmation — no limitation on what can be done, but every
push, repo create, PR/issue create, secret set, release, deploy,
re-run, merge or delete proposes first with تایید / لغو buttons and
runs only on his tap. Approval is consumed once: after he taps
تایید, the op runs immediately — no second confirmation round, no
re-asking after he already said yes. A call without confirmation
returns `{ ok:false, needsConfirm:true, proposal }` and executes
NOTHING. Proposals live in the v2 pending-action design
(confirm/cancel, 5-minute expiry, owned by server.js). Read-only
reads and drafts need no approval.

## Account flows

- **Signup** (`action=signup-prep`, needs `username`): GitHub has
  NO API endpoint that creates an account, and the signup form has
  a captcha the bot cannot pass — the bot never claims otherwise.
  What it does for real: creates a temp email (REUSED
  `temp-email.js` — GuerrillaMail first, inbox held ~60 min),
  generates a strong password (never stored), and hands over
  email + password + the exact steps. He (or a browser task) fills
  the form at github.com/signup and solves the captcha.
  `action=signup-code` (`address`) then polls the held inbox and
  returns the real verification code read from a real message.
  The account counts as created only when GitHub accepts the code
  and `GET /user` answers with the new token.
- **Login** (`action=login`): token-only. GitHub removed password
  auth for the API — there is no password-login endpoint, and the
  bot never asks for a GitHub password. It takes the PAT from env
  or the DM store, calls `GET /user`, and reports who it belongs
  to (login, name, public repos). A wrong token is reported
  (401), never faked.

## Actions (dispatch: `github.js` `githubAction`)

Reads (no approval, no token needed for public repos):
- `token-status` — hasToken + source only.
- `login` / `verify-login` — verify the token against GET /user.
- `repo` — one repo: description, private, default branch, stars,
  forks, language, Pages flag. Args: `repo` (owner/repo or full URL).
- `repos` — list repos (`user` for someone else's; without it, his
  own — needs token). `limit` (max 100).
- `branches` — branches + head SHAs + protected flag.
- `commits` — recent commits (`branch`, `path`, `limit`).
- `file` — read a file from a branch (`path`, `branch`); a
  directory path lists its entries instead.
- `verify-blob` — read a blob back by SHA from the API
  (`sha`) — the ONLY push proof (see lessons L4).
- `search` — `searchKind` repos/code/issues + `query`, `limit`.
- `issues`, `prs` — open issues / PRs (`state`, `limit`).
- `runs` / `run` — Actions runs (`branch`, `status`) / one run
  (`runId`): status + conclusion + branch + SHA.
- `pages` — Pages status + URL (deploy state only — never push
  proof, see L4).
- `releases` — releases (`limit`).
- `curl` — build the equivalent curl command for a call
  (`path`, `method`, `body`); token never embedded, body in a
  temp file (L2).

Writes (all approval-gated — propose first, run on تایید only):
- `create-repo` — `name`, `private` (default true), `description`,
  `autoInit`.
- `create-branch` — `repo`, `branch`, `from` (default main).
- `create-issue` — `repo`, `title`, `body`, `labels[]`.
- `create-pr` — `repo`, `title`, `head`, `base` (default main), `body`.
- `rerun` — re-run an Actions run (`repo`, `runId`).
- `create-release` — `repo`, `tag`, `name`, `body`, `draft`,
  `prerelease`.
- `push` — API push of exact files (`repo`, `branch`, `message`,
  `files=[{path, content}]`). See "Push" below.
- `upsert-file` — one file via the contents API (`repo`, `branch`,
  `path`, `content`, `message`, `sha` when updating).
- `set-secret` — repo secret (`repo`, `name`, `value`). Uses the
  `gh` CLI when present (it does the libsodium sealed-box
  encryption GitHub requires); if `gh` is missing it refuses
  honestly and says how to install it. Value passed as one argv
  element, never a shell string, never logged.
- `list-secrets` — secret NAMES only (values are never retrievable
  via the API).

Local git push is separate and unchanged: `/skill github
action=push` WITHOUT `files` still runs `build.js` `deployGit`
(local `git add/commit/push`, confirm-gated, needs a remote).
With `files` it is the API push above.

## Push — how it works, and its proof

`push` (github.js `pushFiles`):
1. Read the branch head ref, then the head commit → base tree.
2. Create one blob per file from the EXACT bytes given
   (base64 when `encoding:'base64'`) — never re-serialized.
3. Create a tree with ONLY the changed entries + `base_tree`
   (lesson L3 — never the full recursive tree).
4. Create the commit (parent = old head), move the branch ref
   (never force).
5. PROOF: every new blob is read back by SHA from the API
   (`verify-blob`) and compared. The result carries
   `commitSha` + `verified[]` + `evidence`. A push that was never
   made is never reported as pushed; if blob verification fails,
   the result says plainly the push is unconfirmed — it does NOT
   claim success.

## Proven lessons — encoded in the client, do not relearn

- **L1** Python urllib to api.github.com FAILS with
  RemoteDisconnected — this client uses Node fetch; any shell
  fallback uses curl, never urllib.
- **L2** Large request bodies cannot be passed as a curl `-d`
  argument (Argument list too long) — write the JSON body to a
  temp file and use `curl -d @file`. `curlCommand()` does this.
- **L3** Posting the FULL recursive tree fails with HTTP 502 —
  post only changed entries with `base_tree` set.
- **L4** Pages can serve the OLD commit minutes after a push —
  verify via the GitHub API blob path, never Pages. `pagesStatus`
  is deploy state only.
- **L5** Folder part filenames must be verified with a Pages fetch
  before uploading (e.g. `download-data/dn/archive-part-1.html`,
  NOT `dn-part-1.html`). `pushFiles` uploads exactly the paths
  the caller names — never guesses a path.
- **L6** H3 numbers are global (max live + 1) — this client never
  renumbers or rewrites content; what is handed over lands
  byte for byte.
- **L7** Play-index serialization round-trips byte-identically
  only with `json.dumps(indent=1, ensure_ascii=False)`; indent=2
  inflates ~333 KB. Same rule here: blobs are created from the
  exact bytes given.

## Error diagnosis (github.js `diagnoseError`)

The status + GitHub's own message decide — never invented:
- 401 bad token → make a fresh PAT, re-paste in DM.
- 403 rate limit → 60/hr without token, 5000/hr with; wait.
- 403 forbidden → token lacks the scope, or no access to the repo.
- 404 → wrong owner/repo/branch — or a private repo without the
  right token (GitHub returns 404 for those too).
- 422 → usually a duplicate name (repo already exists) or an
  invalid field.
- 502/503 → transient; retry — and if a full tree was posted,
  send only changed entries with `base_tree` (L3).
- Network/timeout → retry with curl + browser UA (L1).

## Rules

- Only the repo and branch he names. Never push to a repo he
  didn't name, never push to main/master without him saying so,
  never force-push, never delete a repo, branch or tag without
  asking first.
- Before pushing: show him the diff — the proposal lists every
  file path + the commit message — so he can approve it.
- Secrets and tokens go in ONLY by him, in the bot's DM (or a
  Codespaces secret) — never in chat, never in a file the bot
  writes, never in a log.
- Never invent numbers — quote the exact API output (commit
  hashes, run IDs, pass/fail, SHAs).
- If a push or an Action fails, report the exact error and stop —
  do not retry a push that already partially landed without
  checking what is live first (read the ref + the blobs back).
- Keep commit messages short and clear, in his words where he
  gave them.
- Live write calls need his token and are verified at deploy
  time — until then the client reports `needsToken` plainly.
