---
name: goals-tracking
description: Keep durable goals and commitments for Alireza — add a goal, log progress, finish it, and remember what he promised whom by when.
source: Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01), code-only; no Hermes-box original — the box had no goals skill. New module goals.js + this text.
status: wired-new
---

# Goals Tracking

Use when Alireza sets a goal, wants to track progress, or makes a promise to someone.

## What it can do

- Add a goal: title, optional numeric target + unit, optional deadline.
- Log progress: a new number or a dated note; percent is always computed from the stored numbers, never typed.
- Finish a goal, list open/done goals, delete a goal.
- Commitments: what he promised, to whom, by when — kept or missed, no percent.
- Goals live in goals.local.json and survive a bot restart.

## Rules

- Never invent a goal, a target, or progress — only what he stated.
- A goal never reminds by itself; reminders are the scheduler's job (reminders-notes) and only fire while the bot is awake.
- Percent comes from current/target on disk, never from memory.
- Timers die when the codespace stops — say so when he asks for a reminder, don't promise 24/7.
- Approval gate (user 2026-12-02 00:20): DELETING a goal proposes first — تایید/لغو card, 5-min expiry, single use; the delete runs only on تایید. Add/complete/update need no separate approval: the request itself is the approval.
