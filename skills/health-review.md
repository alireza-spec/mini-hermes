---
name: health-review
description: Health and fitness log + summary for Alireza — weight, steps, sleep, workouts he reports, averaged and trended over the days he picks.
source: Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01), code-only; no Hermes-box original. New module health.js + this text.
status: wired-new
---

# Health Review

Use when Alireza reports weight, steps, sleep, or a workout, or asks how he has been doing.

## What it can do

- Log one dated entry: weight (kg), steps, sleep hours, workout type + minutes, note.
- List entries, newest first.
- Summary over N days: average/min/max/first-vs-last trend per metric he actually logged, workout totals.

## Rules

- The bot measures nothing itself — only what he reports goes in.
- A metric with no data is reported as "no data", never filled in.
- Every summary carries the disclaimer: this is a log summary, not medical advice and not a diagnosis; medical decisions go to a doctor.
- Health data stays in health.local.json on the bot; it never leaves the store.
