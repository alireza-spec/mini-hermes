---
name: meeting-follow-up
description: Turn meeting notes or a transcript into decisions and owned action items — as a real .md file (and .docx on request), verified on disk before delivery.
source: Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01), code-only; no Hermes-box original. New module meeting.js + this text.
status: wired-new
---

# Meeting Follow-up

Use when Alireza sends meeting notes or a transcript and wants decisions + action items out.

## What it can do

- With the AI brain: decisions + action items (owner + due date) from the text, in Persian.
- Without AI: extractive fallback — only lines carrying a decision/action marker are lifted verbatim, marked as extracted, not AI-read.
- Writes a real .md file first (and .docx when asked) and verifies it on disk before claiming the follow-up is done.

## Rules

- Never invent an attendee, a decision, a date, or an owner — a missing owner/date stays "نامشخص" in the output.
- The AI prompt forbids adding anything beyond the text; if the AI fails, fall back to extraction and say so.
- Never claim the follow-up is done before the file exists and is verified.
- Live status (umbrella bar): this is a long task — it reports phases (Thinking/Working) through onProgress, updated in place on the same message with a Stop button, by the presentation layer. No fixed button grid, no dead buttons; buttons under the answer are contextual (from buttons.js) and do their real function.
