---
name: site-bot-health-checks
description: Health-check the site and the bots: gateway, FreeLLMAPI, and the live endpoints.
source: rebuilt on this VM 2026-12-01 (Mini-Hermes skills completion); original text was box-only, batch A verified 2026-11-22 on the Altare box — this is a rebuild, not the original text.
status: queued-not-taught
---

# Site Bot Health Checks

Use when Alireza asks to check whether the site and the bots are healthy and answering.

## Tools

- curl to probe a service and print its HTTP status: `curl -s -o /dev/null -w "%{http_code}" http://localhost:3001/v1/models` (install: none).
- jq to read JSON from a health reply: `jq --version` (install: none).
- node to check the bot runtime: `node --version` (install: none).

## What it can do

- Check the site answers with a live HTTP status from curl.
- Check the gateway and FreeLLMAPI are answering, and say which one is down if either fails.
- Check FreeLLMAPI answers on its models endpoint.
- Read JSON health replies with jq and report the exact fields.
- Give one short verdict: healthy, degraded, or down, with the failing check named.

## Persian triggers

- «سایت سالمه» — is the site healthy.
- «بات کار می‌کنه» — is the bot working.
- «سایت بالا نمیاد» — the site is not coming up.
- «سلامتی بات رو چک کن» — check the health of the bot.

## Rules

- Never invent numbers — status codes and timings come from a fresh curl run.
- Run the real check before answering — never say healthy from memory.
- If a check fails, name the failing service and show the exact error.
- If the site is down, say so plainly and do not guess the cause.
