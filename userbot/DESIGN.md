# Mini-Hermes userbot — DESIGN

Status: **design only, not built, not logged in.** No session exists, no
login has been attempted, no credential is stored anywhere in this repo.

## Account decision (user, 2026-12-01 02:01, corrected 02:04)

**No login now.** The userbot logs in only when Alireza says so, to
whichever account he names at that moment — any account, not only Soma.
Soma is the first candidate (the test account the main Hermes
telegram-mcp plan uses) but it is not hard-coded: the expected-account
check and the session file are set per chosen account at login time
(`userbot/<account>.session`). One account active at a time.

## The problem Bot API cannot solve

`server.js` is a Bot API bot. A bot can only do what Telegram allows a
bot to do: answer messages sent to it, act in chats where it is a member
(and, for admin actions, only where it was made admin), press nothing,
read no chat history it was not addressed in. Everything Silco does
**as Soma** — the test user account — needs MTProto, the protocol real
Telegram clients speak. That is what this userbot adds.

## Architecture: a sidecar, not a rewrite

- `server.js` stays exactly as it is: Node, zero dependencies, Bot API
  long polling. It remains the only thing that talks to Telegram as the
  bot, and the only thing Alireza talks to.
- The userbot is a **separate sidecar process** in the same codespace:
  `telegram-mcp` (chigwell/telegram-mcp, Telethon under the hood),
  speaking MCP over streamable HTTP on `127.0.0.1:8765` (`/mcp`).
  `server.js` (or a small bridge built later) calls it over localhost
  only — the MCP port is never exposed outside the codespace.
- The sidecar starts only when a session exists for the chosen
  account. No session, no sidecar: `server.js` reports the userbot as
  unavailable instead of pretending it worked.
- The sidecar is **not** a second brain. The model, the allowlist (the
  same three Hermes people), the confirm/cancel flows and the memory
  stay in `server.js`. The sidecar is hands only: it executes the
  Telegram actions the bot asks for, and nothing else.
- One process, one session, one connection. telegram-mcp in HTTP
  transport holds a single Telethon connection for all callers, which
  is exactly what Telegram wants (many parallel sessions from one
  account get throttled and flagged).

## What it can do

All of this is done **as the logged-in account**, so every message,
join, promotion or edit appears to come from that account — never from
the bot, never from Alireza's main account (unless that is the account
he chose to log in with).

- **Log in as a user:** QR scan (first choice) or phone number +
  verification code (fallback). See "Login flow" below.
- **Channel admin:** list channels Soma admins, promote/demote admins,
  set admin rights, ban/unban users, manage invite links, slow mode,
  default permissions, edit channel info/photo.
- **Bot testing:** send commands to a bot as Soma, read its replies,
  list its inline buttons and press them (callback and URL buttons),
  read the bot's answer — the same loop Silco uses when testing the
  Family Night bot and other bots from Soma.
- **Folders:** list, create, update, reorder and delete Telegram
  folders; snapshot a folder layout before changing it so a bad edit
  can be undone.
- **Chat access:** list chats, search history, read messages in any
  chat Soma can see, export history, mark read, get participants.
- **Send messages:** send/edit/delete/forward/pin messages, reply,
  send files and media, schedule messages, vote in polls.
- **Contacts and calls history:** list/search contacts, list calls
  (read-only history, not placing calls).

## What it cannot do (hard limits)

- **Voice/video calls:** Telethon does not support placing Telegram
  calls. Call history can be read; a call cannot be made.
- **Be always on:** the codespace is on-demand only (120
  core-hours/month free, about 2 hours a day on 2 cores, auto-stop
  after 30 minutes idle). The userbot sleeps with the codespace, like
  the bot. While the codespace is stopped it hears nothing and does
  nothing.
- **Act as two accounts at once:** one session, one account. A
  second account needs a second login and its own session file; only
  one account is active at a time.
- **Do anything without the codespace running:** there is no other
  host for it. VYCE/Hoody/Altare are separate questions, not this
  design.

## Capabilities table

| Action | Bot API (already) | MTProto userbot (new) | Impossible on Codespaces |
|---|---|---|---|
| Answer DMs / group mentions as the bot | yes | — | — |
| Send a message as the logged-in account | no | yes | — |
| Read history of any chat the account can see | no | yes | — |
| Admin a channel the account admins (promote, ban, invite links, slow mode) | only if the bot itself was made admin | yes, with the account's rights | — |
| Test a bot: send commands, press its inline buttons | no | yes | — |
| Create / reorder / delete folders | no | yes | — |
| Join / leave groups, create groups and channels | no | yes | — |
| List contacts, search chats, export history | no | yes | — |
| Place a voice/video call | no | no (Telethon has no calls) | — |
| Run while the codespace is stopped | no | no | yes — impossible: on-demand only |
| Use the same session in two places at once | — | no (conflict, see Risks) | — |

## Login flow (at build time only — never now; phone-first, any account)

Login happens only when Alireza orders it, and only for the account he
names then. The flow is phone-first — the bot asks, he answers, one
step at a time:

1. **The bot asks for the phone number** of the account to log in
   with. Alireza sends the number. It is used only for this login and
   is never stored in any file or in memory.
2. **The code:** Telegram sends a login code to that account. The bot
   asks for the code; Alireza sends it. The code is never stored.
3. **Two-step verification:** if that account has 2FA enabled, the bot
   asks for the 2FA password; Alireza sends it. It is never stored.
4. **api_id / api_hash:** from the official Telegram Desktop identity
   via opentele2 — the same route the VM's telegram-mcp uses
   (`write_env_from_opentele2.py` logic: read the identity, write the
   two values, never print them). They are **never typed in chat**,
   never written into any repo file. At setup they go into the repo's
   Codespaces secrets, and the sidecar reads them from the
   environment only.
5. **Session storage:** the login creates a **file session**
   (`userbot/<account>.session`, SQLite, keeps the update cursor so
   reconnects only fetch the missed delta). File mode `0600`, inside
   the codespace workspace, listed in `.gitignore`, **never committed,
   never pushed, never copied anywhere else**. If the codespace is ever
   deleted (30 days after stopping), the session dies with it and the
   login is repeated — a two-minute job, not a disaster.
6. **Expected-account check:** `TELEGRAM_EXPECTED_USERNAME` is set to
   the chosen account's username at login time, so the sidecar refuses
   to start if the session ever belongs to a different account.
7. **Chat allowlist:** `TELEGRAM_ALLOWED_CHAT_IDS` is set at build
   time to the chats the userbot may touch. Without it, the sidecar
   can in principle read any chat the account can see — so the
   allowlist is part of the build, not an afterthought.
8. **QR fallback:** if the phone flow fails, the session generator
   (`session_string_generator.py --qr`) prints a QR code and Alireza
   scans it with that account's Telegram app. QR is the fallback,
   not the first choice.

## Risks — read first

- **Soma is already spam-reported / limited.** Its Telegram Web
  session has been frozen since 2026-11-25 and the account carries a
  spam flag. Automation on a limited account is more likely to draw
  FloodWaits and further limits. Every action goes through the
  sidecar's flood gate (per-operation rate limits + circuit breaker
  from telegram-mcp) and through the bot's confirm flow for anything
  destructive — but the risk cannot be removed, only managed. If
  Soma gets limited further, the userbot stops and reports it; it
  does not retry through the limit.
- **One session, ONE place at a time.** The same Soma session is also
  the main Hermes telegram-mcp plan (Altare box). Telegram forbids
  one session (auth key) being used from two IPs at once
  (`AuthKeyDuplicatedError`) and may permanently invalidate it.
  **Rule: the Soma session lives in one place at a time.** While
  Mini-Hermes uses it, the Altare telegram-mcp must stay off — and
  vice versa. If the Altare box ever comes back and its telegram-mcp
  starts, the Mini-Hermes sidecar must be stopped first. This is the
  single most dangerous failure mode in this design.
- **A userbot acts with a user's full authority.** Unlike the bot,
  which can only do what it was allowed, Soma can delete messages,
  remove members, leave groups and post as Soma. Every destructive
  action goes through the bot's confirm/cancel buttons first, and
  the sidecar's exposed tools are restricted
  (`TELEGRAM_EXPOSED_TOOLS`) to read-only plus an explicit list of
  write tools — never `all`.
- **Session theft = account theft.** The `.session` file is the
  account. It never leaves the codespace, is never committed, never
  emailed, never pasted. Anyone with the file owns Soma.
- **FloodWaits are surfaced, not slept through.** A FloodWait returns
  the wait duration and the agent does not retry early. Bulk actions
  (many sends, many lookups) are the fastest way to earn one.

## Disk budget

Telethon + python-dotenv: tens of MB. The session file: kilobytes.
Transcript cache (SQLite, if transcription is ever enabled): small
and bounded by config. Folder snapshots and exports: kilobytes, and
anything bigger goes to `/tmp` and is deleted after delivery, per
`DISK_BUDGET.md`. The userbot adds **well under 100 MB** to the
~1 GB tools budget — it is not what fills a disk. No model
downloads, no Playwright/Chromium (ApiTap's Chromium is a separate,
still-queued decision), no film files.

## What is still needed before it can run

1. **The build step itself** (login, sidecar wiring, bridge in
   `server.js`) — designed here, not built. The bridge that lets the
   Node bot call the MCP sidecar is the next build job after this
   design is approved.
2. **The chosen account's username** for the expected-account check
   (the value itself goes into a Codespaces secret at login time,
   never in a file).
3. **The chat allowlist** — which chats the userbot may touch.
4. **The phone number from Alireza** at login time, then the login
   code, then the 2FA password if that account has it.

Nothing in this design requires anything from Alireza today.
