# Mini Hermes

A minimal Telegram bot — a light version of Hermes that answers in
private chats and in groups. Long polling (`getUpdates`), Node.js, **zero
external dependencies** (pure global `fetch` + Node built-ins).

It does one job: in a private chat it answers every message and works
on files; in a group it answers only the owner (or someone the owner
gave access to), only when summoned. It answers in short, human,
colloquial Persian — with a light version of Silco's voice (low, slow,
deliberate, dry wit, loyal). It never mocks, never nags, never invents
a capability list: `/help` lists only the real commands and the real
loaded skills.

No inbound HTTP, no webhook, no public URL: the bot polls Telegram, so it
works in a GitHub Codespace (whose URL changes on every start) and on any
machine with outbound internet.

## v2 — what it can do now

- **Router hard rule:** any message starting with `/` is a command
  and NEVER reaches the AI. Known command → its real handler.
  Unknown command → a deterministic Persian reply naming the command
  + the real command list + menu buttons. A command is never answered
  by a chat ramble. (This was the most-reported v1 defect: `/model`,
  `/disk`, `/status`, `/limits` and `/start` all came back as invented
  AI jokes. Each of the five has an acceptance test in
  `test/local-test.js` proving the real-data answer and zero AI calls.)
- **Welcome card:** `/start` shows the Vega-shaped card — greeting,
  one-line description, a collapsible «امکانات» section (∨/∧ toggle
  button edits the message in place) and a full-width button grid
  (راهنما و قوانین، کارخانه تولید محتوا، سرویس‌های هوشمند، جعبه
  ابزار، حافظه، افزودن به گروه، پشتیبانی). Every button maps to a
  real handler; there is no Language button (no fa/en toggle is
  implemented) and no channel line (Mini-Hermes has no channel).
- **Local commands (real data, no AI call):** `/disk`, `/status`,
  `/limits`, `/memory`, `/help`, `/model`, `/new`, `/scan`,
  `/clear-memory`, `/run`, `/cancel`, `/secrets`, `/secret`,
  `/access`, `/gif` — see the table below. Numbers always come from
  the live system, never invented. `/model` shows a picker with the
  real current model marked and switches it per user (persisted);
  `/new` resets the conversation context.
- **Natural questions:** ask about limits, disk space, the terminal
  or any section in plain Persian — every AI call gets a live-facts
  block (disk free, RAM, uptime, quota, skills count, which media
  tools are present or missing), so the answer uses real numbers.
- **Confirm / cancel / done:** anything consequential (for example
  clearing memory) first asks with تایید / ویرایش / لغو buttons.
  تایید runs it and the message is edited to انجام شد with the real
  result; لغو — or 5 minutes without an answer — edits it to لغو شد.
  ویرایش lets the owner fix the detail first and re-issues the card.
  Nothing consequential runs without that confirm.
- **Live progress:** long jobs (for example `/scan`) edit one
  message about once a second with a block progress bar
  (`[██████░░░░] 60٪` + the current step) and a control bar
  (توقف موقت / ادامه / توقف) — pausing really pauses the work,
  stopping really stops it. `/cancel` stops a running job the same
  way. Every state (running, paused, waiting for approval, done,
  failed, cancelled) shows only the buttons that fit it.
- **Live status (Xscape style):** every AI answer starts as one
  edited status message — «✦ در حال پردازش...» with phase lines
  that grow (`[+]` finished, `[>]` current, ◐◑◒◓ spinner) and the
  elapsed seconds, plus a Stop button. The chat action at the top of
  the chat matches the real phase (`typing` while thinking,
  `upload_photo` / `upload_document` / `upload_video` /
  `upload_voice` / `record_video` / `record_voice` while sending or
  processing media), refreshed every ~4 s while the work runs and
  cleared when it ends. Button taps are answered instantly
  (`answerCallbackQuery` first), edits throttle to ~1/s.
- **Next-step buttons:** after every completed task or answer the
  final message carries 2–3 contextual next-action buttons (after
  `/disk`: دوباره چک کن / حافظه / محدودیت‌ها; after a chat answer:
  خلاصه کن / ترجمه کن / ایده بده; after a subtitle job: تصحیح /
  همگام‌سازی). Every button is wired — a dead button does not ship.
- **Safe terminal:** `/run` runs read-only commands only
  (`df -h`, `du -sh`, `ls`, `node --version`,
  `command -v ffmpeg/ffprobe/mediainfo`) via `execFile` with no
  shell, a 15-second timeout and output capped at 4000 characters.
  Anything else is refused plainly, never executed.
- **High memory:** 30 turns in RAM per speaker (was 3), plus a
  persistent file `memory.local.json` (capped at 256 KB, gitignored,
  never pushed) holding per-user facts and short summaries of older
  turns, so old conversation survives a restart. See DISK_BUDGET.md.
- **Skills index:** at startup the bot reads `skills/` (count +
  name/description) and names the relevant skills to the model when
  a message mentions زیرنویس، ترجمه، فیلم، عکس، موزیک or تلگرام.
  Skills stay reference-only — `server.js` does not execute them.
- **Files:** photo, document, video, audio and voice in DM are
  received, acknowledged at once (name, type, size), downloaded to
  `/tmp`, analysed and, when asked, converted and sent back. See
  "Files" below.
- **GIF + inline mode:** `/gif` (or a photo/video with a «گیف»
  caption) makes an animated GIF with Persian text (Vazirmatn,
  RTL, black stroke; video trimmed to the first 10 s). Inline:
  `@MiniXhermes_bot <question>` in any chat answers with an article.
  Both are allowlisted only. Inline also needs `/setinline` in
  BotFather (one minute, done by the owner on his phone).
- **Group access:** groups are owner-only by default; the owner can
  grant limited, time-limited access by replying to someone's
  message. See "Group access" below.

## Glass UI — an honest note

Telegram has no glassmorphism, so there is no glass UI to build.
The clean equivalent here is: one edited message per task, an
inline keyboard, a live progress bar, and short Persian with no
clutter. That is what v2 does — it does not claim a glass UI exists.

## Local commands

| Command | What it does | AI call? |
|---|---|---|
| `/start` | Welcome card + collapsible capabilities + button grid | no |
| `/help` | Command list (only real commands + real skills count) | no |
| `/model` | Model picker with the real current model; tapping switches it (persisted per user); `/model <name>` also works | no |
| `/new` | Resets the conversation context + the current working file | no |
| `/status` | Uptime, RAM, Node, model, keys configured (count only), tools present/missing, polling state | no |
| `/disk` | Disk total/used/free, skills count, log size, memory-file size, tools | no |
| `/limits` | Codespaces quota: 120 core-hours/month, ~2h/day on 2 cores, idle auto-stop, 32 GB disk, 8 GB RAM | no |
| `/memory` | Turns stored, saved summaries, facts count, memory-file size vs 256 KB cap | no |
| `/scan` | Disk scan with a live progress bar and pause/resume/stop buttons | no |
| `/clear-memory` | Asks تایید / ویرایش / لغو first, then clears your conversation memory | no |
| `/run <cmd>` | Read-only terminal (allowlist only, 15 s timeout, 4000-char cap) | no |
| `/cancel` | Stops your running task; its message is edited to لغو شد | no |
| `/secrets` | Lists only the LABELS of stored secrets (DM-only, allowlist-only) | no |
| `/secret <نام>` | Gives back the one named secret (DM-only, allowlist-only) | no |
| `/access` | Group grants list + revoke buttons (owner-only, in the group) | no |
| `/gif [متن]` | Makes a GIF from the replied-to photo/video, or waits for media | no |

Every command has a test case in `test/local-test.js` proving it
answers; a command with no passing test does not ship. Commands work
in private chats directly. In groups they need a summon (mention,
reply to the bot, or the bot's name) AND the owner or a grant — see
"Group access".

## Trigger rules

- **Private chats.** Every message is answered, no reply needed. A
  file received in DM becomes that user's current working file: the
  next message with a file-task keyword (زیرنویس، ترجمه، تصحیح،
  تبدیل، گیف، خلاصه، ...) applies to it even as a separate message.
- **Groups: owner-only by default.** The bot answers and runs tasks
  for ONE person — the owner (`OWNER_ID`, default first entry of
  `ALLOWED_USERS`, `1055945969`). Not for other group members, not
  even for the other two allowlisted people — unless the owner gave
  them a grant (see "Group access").
- **Only the three Hermes people can use it.** Anyone else is ignored.
  The list is `ALLOWED_USERS` (comma-separated Telegram user ids,
  default `1055945969,8526474500,6991567015`).
- In a group it responds ONLY when summoned, and only by people with
  access:
  1. the message **mentions the bot** (`@username` in the text or caption), or
  2. the message is a **reply to one of the bot's own messages** (or to
     an inline message carrying the `[minihermes]` marker), or
  3. the message calls the bot's **name as a standalone token** —
     «هرمس», «مینی هرمس», «مینی» (word boundaries; «مینیمال» does
     not trigger).
  Anyone else mentioning the name gets complete silence. When
  summoned, the bot first reads the topic: recent group messages and
  the replied-to message go into its context. A name-call with no
  clear question gets a short «بفرما، موضوع چیه؟», not a ramble.
- Everything else is ignored: plain group chatter, mentions of other users,
  messages from other bots, messages with no text, duplicate updates.
- Channels are ignored.
- Memory is high, not infinite: the last 30 turns per speaker in
  RAM, plus `memory.local.json` (256 KB cap, gitignored) for facts
  and summaries of older turns. Speakers' threads are never mixed.

## Group access

- **Default: owner-only** (see above).
- **Limited grants, owner-given only:** in a group the owner replies
  to someone's message saying «مینی هرمس بهش دسترسی بده» + the task
  (e.g. «فقط ترجمه» / «فقط دانلود زیرنویس»). The bot verifies the
  speaker IS the owner, takes the target from the replied-to
  message's author and the scope from the owner's words, stores the
  grant per group + user + scope in the persistent memory file, and
  confirms in the group with the exact scope.
- **Granted users** may use the bot in THAT group ONLY for the
  granted task(s). Anything else gets a short polite refusal.
- **Never grantable:** secrets, `/secrets`, `/secret`, settings,
  userbot, terminal/run, disk/status, memory management, admin,
  grants themselves. If the owner tries, the bot refuses and says
  that task stays owner-only.
- **Limits + revoke:** every grant is scope-limited AND time-limited
  (default 24 hours unless the owner names a duration). The owner
  revokes by replying «دسترسی رو بگیر» / «لغو دسترسی» to that
  person's message, or with `/access` in the group (owner-only,
  lists grants + revoke buttons). Expired grants stop working on
  their own; the bot says so if the person tries again.
- **DM behaviour is unchanged:** all three allowlisted people keep
  full DM access.

## Files

- **Receive:** photo, document, video, audio, voice in DM
  (allowlisted only). Every file gets an immediate acknowledgement
  naming it, its type and its size. In groups a file needs a summon
  too, and the owner/granted scope rules apply.
- **Hard limit (Telegram's, not ours):** a bot can download files up
  to **20 MB only**. Over 20 MB the bot says so plainly in Persian,
  never fails silently.
- **Analyse:** images → Gemini vision (Persian description); audio /
  voice → Gemini audio (transcribe / summarise); video → ffmpeg
  extracts 3 key frames + the audio track, describes the frames and
  transcribes the audio; `.txt` / `.md` / `.json` / `.csv` / `.srt`
  read directly; PDF via `pdftotext`; `.docx` / `.xlsx` / `.pptx`
  are ZIPs — text is extracted with Node built-ins (`zlib` + XML),
  no new dependencies. If a format cannot be read, the bot says
  exactly which format and why, never invents content.
- **Subtitles:** an `.srt` gets a deterministic defect audit
  (numbering, overlaps, long lines, reading speed, untranslated
  lines, duplicates) — computed, never invented — with a
  «تصحیح خودکار» button that fixes numbering/overlaps and sends the
  corrected file back, and a «همگام‌سازی» flow that shifts all times
  by the seconds the user names. `srt ↔ vtt` conversion is built in.
- **Do + send:** conversions and edits (image resize, video → GIF,
  audio extraction, document conversion) are done with ffmpeg /
  the installed tools and sent back with `sendDocument` /
  `sendPhoto` / `sendAudio` / `sendVideo` / `sendAnimation`
  (multipart built by hand, no new dependencies), keeping the real
  name and format. A caption on a file message is the instruction
  for THAT file.
- **Cleanup:** files go to `/tmp` only, never the repo or the memory
  file. Generated outputs are deleted right after sending; the
  working file is replaced (old one deleted) when a new file
  arrives, or cleared by `/new`.

## GIF + inline mode

- **GIF:** `/gif [متن]` — reply to a photo/video to use it, or send
  the media after the command. Photo → 3 s GIF; video → trimmed to
  the first 10 s (said plainly). Persian text is rendered RTL with
  Vazirmatn (falls back to Noto Naskh, then DejaVu), readable black
  stroke, overlaid on the frames with ffmpeg
  (`palettegen` + `paletteuse`, light size, plays natively in
  Telegram). Allowlisted only.
- **Inline:** type `@MiniXhermes_bot <question>` in any chat/PV —
  the bot answers with an `answerInlineQuery` article carrying the
  AI answer. Allowlisted only; anyone else gets an empty result with
  a short «فقط برای کاربران مجاز» note, never the answer. The sent
  article carries a `[minihermes]` marker, so a reply to it
  continues the conversation.
- **BotFather step (owner, one minute, on his phone):** open
  @BotFather → `/setinline` → choose `@MiniXhermes_bot` → set the
  placeholder text (e.g. «سوالت رو بنویس...»). Without this, inline
  mode stays off even though the code is ready.

## Formatting + symbols

- **parse_mode HTML** (never MarkdownV2): `<b>` titles/key labels,
  `<i>` asides, `<code>` numbers/commands/paths, `<u>` sparingly,
  `<s>` struck-out old values. One ruleset, in the UI-text section
  at the top of `server.js`.
- **Escape dynamic text:** any user text, AI text, filename or
  number inserted into an HTML message has `& < >` escaped first,
  or Telegram rejects the whole message.
- **Streaming + formatting:** answers stream as plain text (no
  parse_mode on interim edits); the full HTML is applied only on
  the final edit. On any edit failure the bot falls back to the
  plain-text version — a broken mid-stream tag never leaves a
  message uneditable.
- **Symbols, not emoji (user rule 2026-12-01 02:27):** everything
  the bot's CODE writes (buttons, menus, welcome card, status /
  progress, confirms, command answers, errors, file acks) uses TEXT
  symbols from `SYMBOLS.md` only — zero emoji (verified by grep:
  no emoji codepoints in `server.js`). **Exception — chat mode:**
  the AI's free-form conversational answers may use emoji naturally;
  the model output is never stripped. The boundary is: code-written
  UI = symbols; model-written chat = emoji allowed.
- **Button colours** come from the user's client theme — the Bot API
  has NO button-colour control. The design is the layout, the
  labels, the card shape and the live status, not the colours.

## Secrets — what the bot does, and the residual risk

The bot ACCEPTS tokens/passwords/secrets the owner sends it and GIVES
a stored one back — only in a private chat, only to an allowlisted
user, only the one secret they named. It never objects or lectures
when the owner sends one. Values are stored in `secrets.local.json`
(`chmod 600`, gitignored, never committed), never echoed in
confirmations (label only), never in logs, never in the memory file.
`/secrets` lists labels only, never values. In groups secrets are
never accepted or handled — the reply is plainly «DM-only».

**Residual risk, honestly:** anything sent in a Telegram chat stays
in that chat's history. The bot stores what it is given; it cannot
erase the chat history. The safest route is still Soma's Saved
Messages.

## Streaming

On trigger it sends a live status message at once («✦ در حال
پردازش...» + phase lines + elapsed seconds + Stop button), then edits
that same message as the AI streams in (throttled to about one edit
per second, plain text while streaming), and finishes with one final
edit holding the complete answer — HTML-formatted, with the
quick-action buttons (خلاصه کن / ترجمه کن / ایده بده). If streaming
fails, it falls back to a single edit. On any error the message is
edited to a short honest Persian line with a «تلاش دوباره» button —
it is never left stuck, and never left saying «typing...» after the
bot went silent. Quota/auth errors name the problem AND the
alternative (second key, wait for reset, fresh key from Soma's Saved
Messages).

## Run it on demand in a GitHub Codespace

The bot is only alive while its codespace runs. Start it when you need it,
stop it when you are done — the free quota only burns while it runs.

### 1. One-time setup

1. Create the bot with [@BotFather](https://t.me/BotFather) and copy its token.
2. Get a Gemini API key.
3. In this repo: **Settings → Secrets and variables → Codespaces →
   New repository secret**, and add:
   - `TELEGRAM_BOT_TOKEN` — the BotFather token
   - `GEMINI_API_KEY` — the Gemini key
   - `GEMINI_API_KEY_2` — optional second Gemini key (rotated to on
     401/402/403/429)
4. Add the bot to a group (optional — it also answers in private chats).

### 2. Start / stop

- **Start:** open <https://github.com/codespaces>, find the
  `mini-hermes` codespace and press **Start** — or just tell Silco
  "روشنش کن". The bot is alive about **1–2 minutes** after starting
  (the `.devcontainer` auto-starts `node server.js`; the log is in
  `mini-hermes.log` inside the codespace).
- **Stop:** press **Stop** on the same page, or tell Silco "خاموشش کن".

The bot cannot turn itself on: while the codespace is stopped it hears
nothing, so the start always comes from you (or from Silco when you ask).

### 3. Quota math (GitHub Free)

- Free Codespaces allowance: **120 core-hours/month** — on the default
  2-core machine that is **60 hours/month, about 2 hours a day** if used
  daily. Unused hours do not roll over to next month.
- A codespace **stops by itself after 30 minutes idle** by default
  (settable up to 240 minutes in GitHub Settings → Codespaces →
  "Default idle timeout"). The bot polling in the background does not
  count as activity — if nobody uses the VS Code terminal for a while,
  it stops and the bot goes quiet.
- No card is on file, so there is no surprise bill: when the quota is
  spent, the codespace simply cannot start until next month.

## Environment variables

| Variable | Required | What it is |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | yes | Bot token from @BotFather |
| `GEMINI_API_KEY` | yes | Gemini API key |
| `GEMINI_API_KEY_2` | no | Second Gemini key; rotated to on 401/402/403/429 |
| `TELEGRAM_BOT_USERNAME` | no* | Bot username without `@` (learned via `getMe` if unset) |
| `TELEGRAM_BOT_ID` | no* | Bot numeric id (learned via `getMe` if unset) |
| `GEMINI_MODEL` | no | Default `gemini-3.5-flash-lite` |
| `TELEGRAM_POLL_TIMEOUT` | no | Long-poll wait in seconds, default `30` |

\* Set at least one of `TELEGRAM_BOT_USERNAME` / `TELEGRAM_BOT_ID` if the
codespace cannot reach Telegram at startup; otherwise `getMe` fills them
in on boot.

No secret is ever written into any file. There is no `.env` with real
values — only `.env.example` with empty placeholders.

## Local test

No real Telegram or Gemini calls — everything is stubbed:

```sh
node test/local-test.js
```

It starts a fake Telegram/Gemini server, runs `server.js` against it,
feeds fake updates through `getUpdates`, and checks the startup
(webhook cleared, polling, offset advancing), trigger rules, streaming
edits, and the error path. Exit code 0 means all checks passed.

```sh
node --check server.js
node --check test/local-test.js
```

## Files

- `server.js` — the whole bot: long-polling loop, trigger rules,
  per-speaker memory, Gemini streaming, live status + edits, files,
  GIF, inline mode, group access.
- `SYMBOLS.md` — the non-emoji symbol palette + one-symbol-per-section
  mapping. The bot UI uses only these.
- `BOT_REFERENCES.md` — what was actually verified about the
  reference bots (Xscape/Vega), and what came from the user's phone
  screenshots. Nothing invented.
- `ROUTER.md` — the future FreeLLMAPI-style fallback-chain design
  (not built yet). The command router's hard rule lives in `server.js`
  (`handleTrigger` + the `COMMANDS` registry) and is tested in
  `test/local-test.js`.
- `DISK_BUDGET.md` — disk budget: memory file cap, secrets file,
  `/tmp` cleanup.
- `.devcontainer/devcontainer.json` — Node 20 image; auto-starts
  `node server.js` when the codespace starts.
- `Dockerfile` — `node:20-alpine`, for running the same file in any
  container host (no port is exposed: polling needs no inbound HTTP).
- `.env.example` — empty placeholders only.
- `test/local-test.js` — offline test with stubbed Telegram + Gemini.
