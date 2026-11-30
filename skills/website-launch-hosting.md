---
name: website-launch-hosting
description: Launch and host a website for Alireza — put it online and keep it reachable.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AF, verified 2026-11-25); size matches the box-verified byte count (1290 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Website Launch and Hosting

Use when Alireza asks to put a site online, host it, or check that it is reachable.

## Tools

- curl to check the live site answers: `curl --version` (install: `sudo apt install curl`).
- git to push the site files: `git --version` (install: `sudo apt install git`).
- python3 to serve a site locally for testing: `python3 --version` (install: `sudo apt install python3`).

## What it can do

- Publish a site to a host and give him the live link.
- Check the live link answers with HTTP 200.
- Set up a custom domain when he asks for one.
- Watch the site and tell him if it goes down.
- Roll back to the last good version if a launch breaks.

## Persian triggers

- «سایت رو منتشر کن» — publish the site.
- «هاست سایت» — site hosting.
- «سایت بالا اومد؟» — is the site up?
- «دامنه» — domain.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never show a token or key in chat — secrets stay in the .env file only.
- Check the live link yourself before sending it to him.
