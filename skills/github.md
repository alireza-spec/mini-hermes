---
name: github
description: Work with GitHub — clone, commit, push, repos, and Actions status — for Alireza's repos, only on the repo and branch he names.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch H, verified 2026-11-24); size matches the box-verified byte count (1641 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# GitHub

Use when Alireza asks to work with a GitHub repo — clone it, change files, commit, push, or check a build.

## Tools

- git: `git --version`.
- gh CLI: `gh --version` (install: `sudo apt install gh`, then `gh auth login` — he pastes the token himself, never in chat).
- curl for the GitHub API: `curl --version`.

## What it can do

- Clone a repo he names, check `git status` and `git log` to see what is live.
- Edit files, commit with a clear message, push to the branch he names.
- Check Actions status: `gh run list` and `gh run view <id>` — report pass/fail and the exact error lines.
- Open a repo page or file in the browser when he asks to see it.
- Before pushing: show him the diff (`git diff --stat` + the changed files) so he can approve it.

## Rules

- Only work on the repo and branch he names. Never push to a repo he didn't name, and never push to main/master without him saying so.
- Never force-push (`git push --force`) and never delete a repo, branch, or tag without asking him first.
- Secrets and tokens go into the server ONLY by him, pasted in the console himself — never in chat, never in a file I write.
- Never invent numbers — quote the exact output of git/gh (commit hashes, run IDs, pass/fail).
- If a push or an Action fails, report the exact error and stop — do not retry a push that already partially landed without checking what is live first.
- Keep commit messages short and clear, in his words where he gave them.
