---
name: domain-availability-check
description: Check whether a domain name is free to register, and report its status.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch D, verified 2026-11-22); WARNING: this draft is 1188 bytes but the box-verified copy was 1332 bytes, so the live box text had later edits this draft does not have.
status: verified-draft
---

# Domain Availability Check

Use when Alireza asks whether a domain name is available.

## Tools

- whois: `whois --version` (install: `sudo apt install whois`).
- DNS lookup: `dig` from `sudo apt install dnsutils`; `nslookup` as fallback.

## Rules

- Never invent availability: a domain is "free" only if whois/DNS evidence says so; if the registry blocks the query, say so plainly.
- Never register or buy anything — checking only, unless he explicitly orders a purchase.
- Suggest close alternatives only from real checks, not from guessing.

## Steps

1. Take the exact domain he names (with TLD, e.g. `example.com`).
2. `whois example.com` — no match / "No match for" usually means free; a registrar and dates means taken.
3. Cross-check: `dig +short example.com` — no answer supports free; an answer means taken or parked.
4. Report the verdict with the exact whois/DNS lines that support it, plus 2–3 checked alternatives if taken.

## Accuracy

Never invent numbers or verdicts: quote the real whois/dig output and say when a check was blocked.
