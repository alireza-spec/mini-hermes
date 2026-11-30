---
name: reverse-api-engineer
description: Reverse-engineer a website's hidden API — record its traffic, find the endpoints, generate a typed client Alireza can reuse.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch M, verified 2026-11-24); size matches the box-verified byte count (1620 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Reverse API Engineer

Use when Alireza wants a website's data as a clean API — no official API, no scraping HTML every time.

## Tools

- Chromium + Playwright to record traffic: `npx playwright install chromium` (install: `npm install -g playwright`).
- python3 to read the HAR file: `python3 --version` (install: `sudo apt install python3`).
- node to generate a typed client: `node --version` (install: `sudo apt install nodejs npm`).
- curl to test an endpoint: `curl -s -o /dev/null -w "%{http_code}" URL` (install: none).

## How it works

- Record: open the site in a real browser session and save the network traffic as a HAR file.
- Find: read the HAR, list the XHR/fetch calls, and pick the ones that return the data Alireza wants.
- Test: replay each candidate with curl, check the status and the real JSON it returns.
- Generate: write a small typed client (TypeScript fetch or Python httpx) with one function per endpoint.
- Save: keep the HAR and the client together so the API can be re-checked later.

## Rules

- Record real traffic only — never guess an endpoint URL, never invent a parameter.
- Test every endpoint with curl first and quote the exact status and response.
- Strip tokens and cookies out of the saved HAR before sharing it anywhere.
- Never invent numbers — quote the exact status, sizes, and counts from the real run.
- If the site needs a login, Alireza logs in himself — never invent credentials.
