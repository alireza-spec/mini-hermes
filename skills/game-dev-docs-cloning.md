---
name: game-dev-docs-cloning
description: Game dev docs and cloning for Alireza — read official docs, clone repos, and find the exact page or file.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AB, verified 2026-11-25); size matches the box-verified byte count (1386 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Game Dev Docs and Cloning

Use when Alireza asks for a doc page, a code sample, or a repo to clone — find it, fetch it, and point at the exact part he needs.

## Tools

- git to clone repos and read history: `git --version` (install: `sudo apt install git`).
- curl to fetch doc pages and raw files: `curl --version` (install: `sudo apt install curl`).
- grep and find to search a cloned tree: `grep --version` (install: `sudo apt install grep`).

## What it can do

- Find the official docs page for the feature he asks about and quote the relevant part.
- Clone a repo he names and list what is inside it, with the layout explained.
- Find the exact file and line that implements a mechanic in a cloned project.
- Compare what the docs say with what the code actually does, and flag any mismatch.
- Save the doc or file he needs in a place he can open on his phone.

## Rules

- Fetch the real page or file for every claim — never invent a doc link or a file path.
- Never invent numbers — quote the exact versions, line numbers, and sizes from the real source.
- If a repo is private or a page is gone, say so plainly — never fake the content.
- Keep it short and plain — Alireza wants the answer, not a lecture.
