# Mini Hermes

A minimal Telegram bot — a light version of Hermes that answers in
private chats and in groups. Long polling (`getUpdates`), Node.js, **zero
external dependencies** (pure global `fetch`).

It does one job: in a private chat it answers every message; in a group it
answers when someone mentions it or replies to it. It answers in short,
human, colloquial Persian — with a light version of
Silco's voice (low, slow, deliberate, dry wit, loyal). Nothing else.

No inbound HTTP, no webhook, no public URL: the bot polls Telegram, so it
works in a GitHub Codespace (whose URL changes on every start) and on any
machine with outbound internet.

## Trigger rules

- **Private chats and groups.** In a private chat every message is
  answered; in a group/supergroup only mentions and replies to the bot.
  Channels are ignored.
- **Only the three Hermes people can use it.** Anyone else is ignored.
  The list is `ALLOWED_USERS` (comma-separated Telegram user ids,
  default `1055945969,8526474500,6991567015`).
- It responds only when:
  1. the message **mentions the bot** (`@username` in the text or caption), or
  2. the message is a **reply to one of the bot's own messages**.
- Everything else is ignored: plain group chatter, mentions of other users,
  messages from other bots, messages with no text, duplicate updates.
- Memory is minimal and per-speaker: the last 3 turns of the **current
  speaker only**, per chat. Speakers' threads are never mixed.

## Streaming

On trigger it sends a short placeholder reply (`…`), then edits that same
message as the AI streams in (throttled to about one edit per second), and
finishes with one final edit holding the complete answer. If streaming
fails, it falls back to a single edit. On any error the placeholder is
edited to a short honest Persian line — it is never left stuck.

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
  per-speaker memory, Gemini streaming, placeholder + edits.
- `.devcontainer/devcontainer.json` — Node 20 image; auto-starts
  `node server.js` when the codespace starts.
- `Dockerfile` — `node:20-alpine`, for running the same file in any
  container host (no port is exposed: polling needs no inbound HTTP).
- `.env.example` — empty placeholders only.
- `test/local-test.js` — offline test with stubbed Telegram + Gemini.
