---
name: deep-research
description: Research a topic deeply from several real sources — multi-angle live searches + papers + Persian indexes, with a numbered cited summary and the unknowns named.
source: Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01), code-only; replaces the thin composite behind deep-research-sources. New module research.js + this text.
status: wired-new
---

# Deep Research

Use when Alireza asks for deep research on a topic — not a single search, a multi-source investigation.

## What it can do

- Several live searches, not one: the topic, the topic + review, the topic + current year, and a cross-language angle.
- Paper lanes in parallel: OpenAlex + arXiv + Persian indexes (SID / Magiran / Civilica, browser leg).
- Sources deduped by URL, numbered [1..n]; a cited summary — AI-written with [n] citations when the brain is available, extractive snippets grouped under their [n] when it is not.
- Unknowns named: angles with zero sources, and sources that disagree are both shown.

## Rules

- Every claim carries its source — a claim with no source is marked unverified.
- Two sources that disagree are both shown, with the difference named.
- Dates, prices, and limits come from the source page itself, never from memory.
- Never invent numbers — quote the exact figure from the page, with the page it came from.
- If a page cannot be fetched, say so and try another source — never fake the content.
- Live status (umbrella bar): this is a long task — it reports phases (Searching/Thinking/Working) through onProgress, updated in place on the same message with a Stop button, by the presentation layer. No fixed button grid, no dead buttons; buttons under the answer are contextual (from buttons.js) and do their real function.
