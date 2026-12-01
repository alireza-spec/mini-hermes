---
name: temp-numbers
description: Give Alireza a temp phone number and fetch the SMS code itself from that same site — hand him the code or use it in the flow it is doing for him.
source: built on this VM 2026-12-02 (Mini-Hermes v6.4 TEMP-NUMBER section, user order 2026-12-02 00:01); code in temp-number.js, wired in skills.js.
status: wired
---

# Temp Numbers — the bot fetches the code itself

Use when Alireza needs a temp number for a signup or verification:
the bot picks a number, gives it to him (or enters it in the flow it
is doing for him), watches that number's inbox, and reads the code
back from the SAME site — then either hands him the code or uses it
itself in the flow. A number that was never fetched, or a code that
was never read, is never reported as done.

## HONESTY RULE (user order 2026-12-02 00:08)

«الکی چیزی نگن که کاری انجام داده درحالی که انجام نداده یا ثابت
نکرده» — every "done" claim needs a real execution AND a
verification step first, and the verification evidence (what ran,
what HTTP status came back, what was checked) is part of the reply:

- A number counts as FETCHED only after its site page actually
  listed it (HTTP status + count in the evidence).
- An inbox counts as READ only after a real page fetch returned and
  messages were parsed from it.
- A code counts as FOUND only when it was read from a NEW message
  that arrived after the wait started (message + polls + seconds in
  the evidence). Old messages are baselined and never presented as
  new.
- A wait that timed out says exactly that — polls done + seconds
  waited — never a code, never "done".
- A wait stopped with the Stop button says it was stopped, with the
  polls already done as evidence.

If any step fails, report the exact step and the exact error — never
a success, never a guess.

## PUBLIC-NUMBER WARNING — say it once per public number use

Codes on a PUBLIC temp number are visible to EVERYONE who opens
that inbox page. The bot says so once when a public number is used
(the result carries `publicWarning` on first use only) and never
uses a public number for anything important — money, recovery, or
his real accounts. Private numbers (paid, below) are the only route
for anything that matters.

## Free / public sites — VM probe status 2026-12-02

| Site | Status from this VM | Notes |
|---|---|---|
| freephonenum.com | WORKS — full flow proven | GET /receive-sms 200, number links like /be/receive-sms/460210041; number page 200 with REAL messages («Use 177425 as your login code for Yubo», «验证码为188395»). Default site. |
| receive-smss.com | NOT VERIFIED — homepage fetch failed (25.9s) | Scraper implemented from the known layout, honestly gated: a failed fetch is a failure, never an empty inbox. |
| sms24.me | BLOCKED — HTTP 403 «Your request was blocked» | Scraper implemented; returns the 403 honestly. Datacenter IPs are distrusted there — the codespace re-probe decides. Note: some number pages ask to watch a video to unlock messages. |
| smstome.com | BLOCKED — HTTP 403 | Listed here, NOT wired — no verified page shape. |
| getonsms.com | NOT VERIFIED — fetch failed | Listed here, NOT wired. |

## Commands (via /skill temp-numbers)

- `list` (default) — list public numbers. Args: `site`
  (freephonenum.com | receive-smss.com | sms24.me). Returns
  numbers with country + page URL + `evidence`. **Read-only.**
- `inbox` — read a public number's inbox. Args: `site`, `number`.
  Returns messages (from, body, code if any) + `evidence`. The
  public-number warning rides along on first use. **Read-only.**
- `wait` — watch a public number for a NEW message with a code.
  Args: `site`, `number`, `sender` (optional — only accept a code
  from this sender), `maxWaitMs` (default 180000, max 600000),
  `intervalMs` (default 20000, min 10000). Returns the code with the
  message it came from + polls + waited seconds + `evidence`, or
  the honest timeout report. **Read-only: no approval.**
- `code` — same as `wait`. **Read-only.**
- `use` — use a temp number + its code for a named signup /
  verification purpose on his behalf. Args: `site`, `number`,
  `code` (optional — read from the inbox if omitted), `purpose` /
  `service`. **Needs approval (see below)** — without it, only a
  proposal. On تایید, the bot verifies the code is REALLY in that
  number's inbox (real read) and releases it for that ONE purpose
  only, marked `approvedForUse`; the approval is consumed. The
  actual form submission is the account-creation flow's job, which
  must present this approval.
- `balance` — check a PAID provider's balance. Args: `provider`
  (sms-activate | 5sim | quackr). Needs the provider's env key;
  without it, the refusal names the key and says plainly that
  nothing can be bought. Never spends. **Read-only.**
- `get` — buy a private number. HARD GUARD: refuses unless the env
  key exists AND the user confirmed this exact purchase in chat
  with a price cap. The wiring NEVER passes that confirmation on
  its own, so the bot by itself can only check a balance — it can
  never spend. In this version a confirmed purchase is still
  refused honestly (buy flow not yet connected); no money moves.
  No تایید button is offered for a buy until the buy flow is
  connected — a button that leads to "not connected" would be a
  dead button.

## APPROVAL GATE (user order 2026-12-02 00:20)

«Without ANY limitation, but with his own permission and his own
confirmation» — NOTHING consequential happens without his explicit
approval. Consequential here: using a number/code in a signup
flow (`use`) — and, once connected, buying a private number
(`get`). Both propose FIRST with a تایید / لغو card and run ONLY
on his tap. The gate uses the v2 pending-action design
(temp-approval.js + server.js pendingActions): one proposal id,
5-minute expiry, single-use — one approval is consumed by one
execution, never re-asked after he already said yes, never
re-usable (a replayed, expired or foreign-user approval is refused
by name). Saying «انجام بده» / «تایید می‌کنم» in chat consumes the
pending proposal immediately — no second confirmation round, ever.
Read-only inbox checks and balance checks need no approval at all.

Proposal shape (what the server turns into the card):
`{ ok:true, needsApproval:true, kind, approvalId, proposalText,
confirmDetail, executeArgs, expiresInSec:300 }`. On تایید the
server re-invokes the skill with `executeArgs + approved:true`;
`executeApproved()` validates (exists, kind matches, same user,
not expired, not consumed), marks consumed BEFORE running, then
runs the real function once. If the code is not really in the
inbox, `use` fails honestly — nothing is released, and the
approval stays consumed (a fresh approval is needed to retry).

## Paid providers (API tooling installed, keys NOT wired)

| Provider | Key env var | Balance endpoint | Notes |
|---|---|---|---|
| sms-activate | SMS_ACTIVATE_API_KEY | api.sms-activate.ae/stubs/handler_api.php?action=getBalance | Pay-per-SMS, prices per service/country. |
| 5sim | FIVESIM_API_KEY | 5sim.net/v1/user/profile (Bearer) | Pay-per-activation. |
| quackr | QUACKR_API_KEY | quackr.io/stubs/handler_api.php?action=getBalance (sms-activate-style legacy endpoint) | Rented private numbers; API for 6/12-month rental customers. |

Keys go in Codespaces secrets, set by Alireza — NEVER in chat, in a
file, or in a log. No key is stored anywhere in this repo. Before
any paid purchase: check the balance, state the price, get his
explicit per-order yes. A purchase without that is a refusal, not
a purchase.

## Live status (umbrella order 2026-12-02 00:12)

`wait` is a LONG task. While it runs, the bot shows the live
activity on the SAME message, updated in place — `Working — Ns —
Searching… — <what it is doing now>` (poll number, seconds elapsed)
— with a Stop button, using the existing presentation
infrastructure (`presentation.statusPill`, the task runner in
server.js). This skill builds NO status UI of its own and NO second
progress system; the wait loop only calls the `onProgress` hook
each poll and checks `isCancelled()` each iteration. A Stop tap
ends the wait at once and the reply says plainly it was stopped
(polls done as evidence).

## Buttons

No fixed button grid, no dead buttons. The only buttons that may
appear under a temp-number message are contextual and do a REAL
function, from the result's `nextActions` — e.g. «خواندن دوباره‌ی
اینباکس» (re-runs `inbox` for real), «دوباره پایش کن» (re-runs
`wait` for real). A button that would not run anything real is
never shown. The code itself is text he copies — it is not a
button.

## Rules

- Many sites block public numbers for verification (they are
  over-used). If a site rejects the number, say so plainly and offer
  a different number/site, or the paid private route with a balance
  check first — never fake a delivery.
- Never invent numbers: quote the exact number, the exact message
  count, the exact code from the site's page.
- If a site asks for a CAPTCHA, a video watch, or a human check to
  unlock messages, say so plainly and stop — the bot never solves a
  human check.
- Never use a temp number for his real accounts, money, or recovery.
- Public inboxes are shared: anyone can read the same code. Say so
  (see warning above) and never treat a public code as secret.
