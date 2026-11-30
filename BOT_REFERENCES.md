# Bot references — @Xscape_chatbot and @VegaAI_app

Researched 2026-12-01 (public sources only). No Telegram login, no messages
sent to either bot, no code changed. Method: `t.me` pages via text fetch,
plus web searches for the exact handles, bot directories, and the products
with the same names.

## Verdict up front

Neither bot's in-chat UI could be verified from public sources. A `t.me`
page never shows a bot's start text, menu, or buttons — those only appear
inside Telegram after `/start`, which needs a live session. The only honest
way to capture the two bots' exact look is screenshots from the user's phone.
Everything below is labelled as observed or not observed; nothing is guessed.

## 1. @Xscape_chatbot

- t.me page: https://t.me/Xscape_chatbot
- Reachable: YES (crawled 2026-11-30 22:33 UTC). Content is only the generic
  Telegram landing: "Telegram: Contact @Xscape_chatbot", "If you have
  Telegram, you can contact @Xscape_chatbot right away", "Send Message".
- No description, no start text, no command list, no menu, no screenshots.
- No bot directory, review, or article found that describes this exact
  handle's in-chat UI (searched `"Xscape_chatbot"`, `Xscape chatbot
  Telegram`, bot directories).

### Similar names — NOT verified to be this bot, do not treat as its UI

- "X Agent" (minitelegram listing, handle thexagentbot) — a different
  handle. Its listing is recorded under "Related verified patterns" below
  only because it is the closest public example of a modern Telegram AI
  bot, not because it is Xscape.
- eXscape / exscape.ai — an MCP server + CLI product ($10/mo flat, small
  models stacked per role: thinking, reasoning, conversation, coding,
  vision). Name similarity only; no link to @Xscape_chatbot found.
- "Xscape 14" on Agentverse — a text escape-room agent. Unrelated.

## 2. @VegaAI_app

- t.me page: https://t.me/VegaAI_app
- Reachable: NO — text fetch failed with a network error (DNS/timeout,
  no HTTP status). Not retried. Its live state is unknown from here.
- No bot directory, review, or article found that describes this exact
  handle's in-chat UI (searched `"VegaAI_app"`, `VegaAI app Telegram bot`,
  `vega.chat Telegram bot`).

### Similar names — NOT verified to be this bot, do not treat as its UI

- VEGA at vega.chat — a web AI chat (see "Related verified patterns").
  Its homepage shows no Telegram link and no mention of @VegaAI_app.
- @VEGA_telegram_bot — the bot of VEGA.am (an Armenian ISP). Different
  handle, different product.
- Vega AI in VegaERP — an ERP-embedded assistant (Slovenian/English).
  Different product; its approval-card pattern is recorded below.
- Vega (LaunchDarkly), Vega AI video generator (App Store), Vega AI
  (myvega.ai, education avatars), "Vega" the family OpenClaw agent
  (Substack) — all different products sharing the name.

## Related verified patterns (from the neighbouring products above, NOT from the two named bots)

### X Agent (thexagentbot) — minitelegram listing

Source: http://minitelegram.com/en/apps/thexagentbot

- One bot, several sections: general AI chat, six specialised assistants,
  image generation, video creation, programming section.
- Commands: `/new` (start a new conversation, reset context), `/model`
  (choose chat model), `/programming_model` (choose coding model),
  `/image_model` (choose image model), `/topup` (wallet / subscription).
- Quick actions: summaries, translation, idea generation; web search
  without a separate quota; a library of ready-made prompts.
- Model picker per job (chat / coding / image chosen separately).
- Free tier: 15 messages/day shared between chat and assistants,
  3 images/day. Premium $5 for 30 days unlocks Claude Opus 5, Claude
  Sonnet 5, GPT-5.6 Terra, the coding section, and all image models up
  to 4K.
- Personal account with a wallet and a referral code (10% of invited
  friends' purchases).

### VEGA (vega.chat) — web AI chat

Sources: https://vega.chat/ , https://vega.chat/models ,
https://vega.chat/changelog , https://vega.chat/pricing

- One window, 10 tools: chat, web search, deep research, live voice,
  image, video, music, code/sites, transcription, dashboards.
- Autopilot mode: picks the route itself — Chat, Web, Image, Memory,
  Translate — plus live weather and LaTeX/Mermaid rendering in answers.
- 30+ models in one picker (text, image, video, music, code); a single
  image prompt can go to several models and the results are compared
  side by side.
- Memory in two layers: conversation context (up to 1,000,000 tokens on
  flagship models) and personal facts stored between sessions, reviewable
  and deletable in Settings; custom assistants with preset instructions.
- Files: up to 6 files per message, 100 MB combined; 20+ formats; an
  Anonymize option strips personal data before the model sees it.
- Interrupted replies can be recovered.
- Pricing: no subscription; pay per token from a deposit (minimum $4.90);
  4 free Autopilot requests/day signed in, 2/day as guest; when a free
  model hits its daily quota the bot says so immediately and suggests
  another model or tomorrow.
- Tone on the site: minimalist, one-sentence explanations, prices shown
  next to every model in the picker.

### Vega AI (VegaERP) — approval-card pattern

Source: https://help.vegaerp.com/en/vega-ai

- Anything that creates, changes, or deletes data first shows a review
  card in the conversation with the line "Nothing runs until you
  approve."
- The card has Edit / Approve / Cancel buttons; an auto-approve threshold
  (in EUR) can be set for small actions, six categories always need
  explicit approval.
- Personal data (tax numbers, IBANs, emails, phones, addresses) is masked
  before text is sent to the model and restored only in the answer.

## Patterns to copy into Mini-Hermes v2 (only patterns actually observed)

1. Model picker per job: separate `/model` choices for chat, coding, and
   images — Mini-Hermes already rotates Gemini keys; expose the choice
   instead of hiding it.
2. `/new` to reset context, with the bot confirming the reset in one line.
3. Quick actions as inline buttons under an answer: summarise, translate,
   new idea — one tap, no retyping.
4. Approval card before any create/change/delete action: show the exact
   details, then Edit / Approve / Cancel buttons; nothing runs until
   Approve. (Observed in VegaERP; already planned for v2.)
5. Daily-quota honesty: when a free lane is exhausted, say so at once and
   name the alternative (other key, other model, tomorrow) instead of a
   generic error.
6. Two-layer memory, named in the UI: conversation context + personal
   facts the user can review and delete (v2 already plans a persistent
   facts file; add a `/memory` view/delete).
7. One edited status message per long job (the live-progress pattern both
   reference bots' class uses): placeholder first, then edits with step
   name + percentage; never a new message per step.
8. Ready-made prompt suggestions on /start so a phone user taps instead
   of typing.

## Not observed / do not copy

- The exact start/welcome text of @Xscape_chatbot or @VegaAI_app —
  not public. Do not invent one and attribute it to either bot.
- Their exact menu layouts, button labels, thinking lines, progress-bar
  style, or confirm/cancel wording — not observed. Any copy must come
  from the user's phone screenshots of the two bots.
- Any claim that X Agent (thexagentbot), eXscape (exscape.ai), or VEGA
  (vega.chat) IS @Xscape_chatbot or @VegaAI_app — no evidence links
  them; the handles and products are different.
- "Glassy" / glassmorphism UI: not a Telegram capability. Telegram
  clients render messages as plain bubbles; there is no glass, blur, or
  frosted panel a bot can send. The real equivalent inside Telegram is:
  one clean edited message, short text, inline keyboard, block-character
  progress bar. Do not promise a glass look in Telegram.
- Prices, model lists, and quotas of the two named bots — not observed.
  The $5/30-day premium, Claude Opus 5 / GPT-5.6 Terra, and the 15
  messages/day free tier belong to X Agent (thexagentbot), not to Xscape.
- The live state of @VegaAI_app (exists? online? renamed?) — its t.me
  fetch failed; unknown from here.


## Observed from the user's phone screenshots (2026-12-01 02:15)

Files: `~/workspace/user/files/1000029361_3_ekpm.png` (Xscape سلام),
`1000029362_4_2a1f.png` (Xscape چطوری؟), `1000029363_5_iw8g.png` (Xscape
امروز چنده), `1000029364_6_bb63.png` (Vega /start, capabilities collapsed),
`1000029365_7_9ex3.png` (Vega /start, capabilities expanded). This is the
real reference now — the earlier "unverifiable" verdict is superseded for
these two screens.

### Xscape AI — live processing message

- Plain "سلام" gets a short plain answer: "سلام. سلام، چی می‌خوای؟"
- On every question the header shows "typing" and ONE status message
  appears, edited in place as phases complete:
  `✦ در حال پردازش... context loaded [+] [+]` (early phase)
  `✦ در حال پردازش... session initialized [+] context loaded [+] [+] runtime prepared [>] processing request` (later phase)
- Pattern: a sparkle + "در حال پردازش..." prefix, then phase names in
  plain English with `[+]` after each finished phase and `[>]` on the
  current phase, appended left-to-right as the work advances.
- While it processes, the input bar's mic icon becomes a white square
  (stop) — the client shows a stop control; the bot-side equivalent is
  the توقف button on the progress message.

### Vega AI — /start welcome card + button grid

- /start opens a card: "👋 سلام، من وگا هستم" + one line:
  "دستیار هوشمندت در تلگرام؛ متن، ویس، عکس، فایل یا لینک بفرست."
- A collapsible capabilities section headed "✨ امکانات وگا" with a
  ∨/∧ toggle: collapsed it shows only the heading; expanded it lists
  the capabilities with emoji bullets (chat/consult/code/exercises,
  live search/news/prices/scores, download video from YouTube/Instagram,
  download music by name/text/link, download apps/files, AI image
  create/edit, smart browser + site screenshots, voice reading +
  voice-to-text, read photo/PDF/video/file, programmer + podcast maker,
  make PDF from topic/article/photo, personal memory + shortcuts,
  currency prices/news/QR, APK security scan).
- Then "👇 از منوی زیر شروع کن یا همین حالا بنویس." and "📢 کانال‌های ما"
  with channel names ("ArchiveTel ✦ Vega Enter").
- Button grid (inline keyboard, full-width stacked rows, emoji + short
  label, 1–2 per row, coloured rows in the user's client):
  [📋 راهنما و قوانین] / [✨ کارخانه تولید محتوا] / [🤖 سرویس های هوشمند]
  / [🔧 جعبه ابزار | 🗄 حافظه‌ی وگا] / [⊕ افزودن به گروه و چنل] /
  [📞 پشتیبانی | 🌐 Language / زبان]
- Monthly users shown in the header: Xscape 1,109; Vega 7,892.

### What to copy (and what not to)

- Copy: the welcome-card shape, the collapsible capabilities section
  (implemented as a toggle button that edits the message), the
  full-width button grid with real handlers behind every button, and
  the Xscape growing phase-line status message.
- Do NOT copy: Vega's capability list verbatim — Mini-Hermes lists ONLY
  its own real capabilities. Do NOT invent a feature to fill a button;
  a button with no real handler behind it does not ship.


## More from @XscapeBotNews (user screenshots 2026-12-01 02:21)

Files: `~/workspace/user/files/1000029367_9_ztr0.png` (Nov 19, GIF
capability), `1000029368_10_s03a.png` (Nov 9, inline mode). Ordered by
the user 02:22 — add both, access-gated (allowlisted users only).

### GIF creation + editing (Nov 19)

- "🎬 قابلیت جدید: ساخت و ویرایش GIF" — smart convert of photo/video
  to animated GIF with custom text.
- "⚡ تبدیل هوشمند عکس و ویدیو به گیف متحرک با متن دلخواه"
- "بدون افت کیفیت | پشتیبانی کامل از زبان فارسی و فونت Vazirmatn |
  استروک خوانا"
- Feature table: Persian support = dedicated RTL text-render engine
  with black stroke + Vazirmatn font; multi-media input = static photo
  to GIF or video trimmed to GIF, up to 10 seconds; optimised output =
  light size, standard frame rate, compatible with Telegram's native
  playback. Button: "🚀 ورود به ربات اسکیپ".

### Inline mode (Nov 9)

- "⚡ آپدیت جدید | New Update" — "اسکیپ، مستقیم در پی‌وی شما!":
  no need to add to groups or use long mentions; in private chats talk
  to Xscape directly.
- "تنها کافیست در هر چت یا پی‌وی، آیدی ربات را تایپ کرده و پیامتان را
  بنویسید؛ پاسخ در کسری از ثانیه آماده است و برای ادامه گفتگو کافیست
  روی پاسخ‌ها ریپلای بزنید."
- "🚀 نحوه استفاده سریع (Inline Mode): ۱. داخل پی‌وی طرف مقابل، آیدی
  ربات (Xscape_chatbot@) را تایپ کنید. ۲. یک فاصله (Space) بزنید و متن
  یا سوالتان را بنویسید. ۳. روی نتیجه کلیک کنید تا ارسال شود؛ برای
  ادامه مکالمه کافیست روی همان پیام ریپلای بزنید!"
- Button: "🚀 ورود به ربات اسکیپ" + "📋 کپی عبارت تست".
- Implementation note: inline mode needs BotFather /setinline for the
  bot (owner does it on his phone) plus inline_query handling in code.
