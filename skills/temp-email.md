---
name: temp-email
description: Create a real temp email, hold its inbox, poll for arrivals and forward every new email (with any verification code) to Alireza.
source: built on this VM 2026-12-02 (Mini-Hermes v6.4 TEMP-EMAIL section, user order 2026-12-02 00:01); code in temp-email.js, wired in skills.js.
status: wired
---

# Temp Email — create, hold the inbox, forward arrivals

Use when Alireza asks for a temp email, a throwaway inbox, or a
verification code from a temp inbox — for a signup he asked for, or
any place he needs an address that is not his own.

## HONESTY RULE (user order 2026-12-02 00:08)

«الکی چیزی نگن که کاری انجام داده درحالی که انجام نداده یا ثابت
نکرده» — the bot NEVER says something was done when it was not done
or not proven. Every "done" claim needs a real execution AND a
verification step first, and the verification evidence (what ran,
what HTTP status came back, what was checked) is part of the reply:

- An address counts as CREATED only after the provider returned it
  with a working session/token AND a follow-up inbox read succeeded
  (mail.tm, 1secmail) — a bare 201 is not proof.
- An inbox counts as CHECKED only after a real list call returned
  (HTTP status + message count in the evidence).
- A code counts as FOUND only when it was actually read from a real
  message (message id + sender in the evidence).
- A wait that timed out says exactly that — polls done + seconds
  waited — never a code, never "done".
- A poll stopped with the Stop button says it was stopped, with the
  polls already done as evidence.

If any step fails, report the exact step and the exact error — never
a success, never a guess.

## Providers (free, no key) — VM probe status 2026-12-02

| Provider | Status from this VM | Notes |
|---|---|---|
| GuerrillaMail | WORKS (200 in 23.9s, real address + sid_token) | Default. Inbox ~60 min. Max 3 addresses per run, min 5s between calls. Calls take 20–30s from this VM — timeout is 45s. |
| mail.tm | PARTLY: GET /domains 200 (domain euploading.com); POST /accounts + POST /token both aborted at 35s twice | Flaky/slow here. Full create flow NOT proven from this VM — re-probe from the codespace before ever claiming a mail.tm address was created. |
| 1secmail | NOT VERIFIED: genRandomMailbox failed twice | Treated as unreachable until a re-probe proves otherwise. |

Order: the requested provider first, then the others as fallback —
but a fallback success is reported AS the fallback, never as the
provider he asked for.

## Commands (via /skill temp-email)

- `new` (default) — create an address. Args: `provider`
  (guerrillamail | mail.tm | 1secmail | auto). **Needs approval
  (see below)** — without it, the bot only PROPOSES the creation
  (تایید/لغو card) and creates nothing. On تایید, the address is
  created for real and returned with `evidence`.
- `use` — use an existing temp email + its code for a named
  signup/verification purpose on his behalf. Args: `address`,
  `code` (optional — read from the inbox if omitted), `mailId`
  (optional), `purpose` / `service` (what it is for, e.g.
  «ثبت‌نام در X»). **Needs approval** — without it, only a
  proposal. On تایید, the bot verifies the code is REALLY in the
  inbox (real read) and releases it for that ONE purpose only,
  marked `approvedForUse`; the approval is consumed. The actual
  form submission is the account-creation flow's job, which must
  present this approval — this skill never submits anything to a
  third-party site itself.
- `check` — list the inbox of an address created in this run.
  Args: `address`. Returns messages (id, from, subject, date) +
  `evidence` (HTTP status + count). Only addresses created in this
  run are known — an unknown address is refused honestly, not
  guessed. **Read-only: no approval.**
- `read` — read one message in full. Args: `address`, `mailId`.
  Returns from/subject/date/body (max 4000 chars) + extracted code
  if any + `evidence`. **Read-only: no approval.**
- `wait` — hold the inbox and wait for a NEW message. Args:
  `address`, `maxWaitMs` (default 120000, max 600000),
  `intervalMs` (default 15000, min 5000). Old messages already in
  the inbox are baselined and NEVER reported as new. Each new
  arrival is forwarded to him immediately (see Forwarding) and the
  wait ends. Returns polls + waited seconds + `evidence`.
  **Read-only: no approval.**
- `code` — like `wait`, but returns only when a message with a
  verification code arrives. The code comes from the real message
  only. If nothing arrives, the timeout report (polls + seconds) is
  the answer. **Read-only: no approval.**
- `list` — addresses created in this run. **Read-only.**

## APPROVAL GATE (user order 2026-12-02 00:20)

«Without ANY limitation, but with his own permission and his own
confirmation» — NOTHING consequential happens without his explicit
approval. Consequential here: creating an email (`new`) and using
an email/code in a signup flow (`use`). Both propose FIRST with a
تایید / لغو card and run ONLY on his tap. The gate uses the v2
pending-action design (temp-approval.js + server.js
pendingActions): one proposal id, 5-minute expiry, single-use —
one approval is consumed by one execution, never re-asked after he
already said yes, never re-usable (a replayed, expired or
foreign-user approval is refused by name). Saying «انجام بده» /
«تایید می‌کنم» in chat consumes the pending proposal immediately —
no second confirmation round, ever. Read-only inbox checks need no
approval at all.

Proposal shape (what the server turns into the card):
`{ ok:true, needsApproval:true, kind, approvalId, proposalText,
confirmDetail, executeArgs, expiresInSec:300 }`. On تایید the
server re-invokes the skill with `executeArgs + approved:true`;
`executeApproved()` validates (exists, kind matches, same user,
not expired, not consumed), marks consumed BEFORE running, then
runs the real function once. If the code is not really in the
inbox, `use` fails honestly — nothing is released, and the
approval stays consumed (a fresh approval is needed to retry).

## Forwarding

Every new arrival is forwarded to Alireza as its own message built
by `forwardText()` from the message that was actually read: sender,
subject, date, code (if any), body (max 1500 chars). Nothing is
forwarded that was not read. The forward goes to his DM only —
never to a group or channel.

## Live status (umbrella order 2026-12-02 00:12)

`wait` / `code` are LONG tasks. While they run, the bot shows the
live activity on the SAME message, updated in place —
`Working — Ns — Searching… — <what it is doing now>` — with a Stop
button, using the existing presentation infrastructure
(`presentation.statusPill`, the task runner in server.js). This skill
builds NO status UI of its own and NO second progress system; the
poll loop only calls the `onProgress` hook each poll and checks
`isCancelled()` each iteration. A Stop tap ends the wait at once
and the reply says plainly it was stopped (polls done as evidence).

## Buttons

No fixed button grid, no dead buttons. The only buttons that may
appear under a temp-email message are contextual and do a REAL
function, from the result's `nextActions` — e.g. «خواندن دوباره‌ی
اینباکس» (re-runs `check` for real), «دوباره پایش کن» (re-runs
`wait` for real), «خواندن کامل پیام» (re-runs `read` for real). A
button that would not run anything real is never shown.

## Rules

- Throwaway sign-ups ONLY — never his real email, never spam, never
  evading a ban. Never create addresses in bulk.
- Never invent numbers: quote the exact address, the exact message
  count, the exact code from the provider's response.
- Never complete a signup that asks for payment or identity
  documents. If a site blocks temp mail, needs a phone number, or
  shows a CAPTCHA, say so plainly and stop.
- Sessions live in memory only and die with the process — a temp
  inbox is never persisted to disk.
- The old `temp-email-accounts` skill (GuerrillaMail only, via
  tempmail.js) still exists; this skill is the multi-provider
  replacement for new work. Do not duplicate its text here.
