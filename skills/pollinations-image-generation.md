---
name: pollinations-image-generation
description: Generate images with Pollinations (free, no key) — flux by default — and send the image back in the chat.
source: draft found on this VM, but NOT in the verified-130 list — status unclear (prepared but never taught, or taught without being recorded). Treat as untaught until the Altare box returns and the box copy can be checked.
status: draft-unverified-status
---

# Generate Images with Pollinations

Use when Alireza asks for a picture, an image, a poster background, or "make me an image" — anything he wants generated, not edited.

## How (the free route — verified live 2026-11-23)

- No signup, no API key. One URL returns one image:
  `curl -s -m 120 "https://image.pollinations.ai/prompt/{URL-encoded prompt}?model=zimage&width=1024&height=1024&seed={random}" -o out.jpg`
- Default model is `zimage` — verified strongest of the free models on 2026-11-23
  (sharp fur detail, photographic). Fallbacks in order: `imagen-4`, then `flux`.
  `flux` is the weakest — never use it first. `klein` and `gptimage` are also free
  but untested here.
- PROMPT RULE (this decides the quality): never send his bare one-line description.
  Always expand it into a rich photographic prompt: subject + action + light
  (golden hour, soft window light) + camera/lens (Canon EOS R5, 85mm f/1.4) +
  depth of field + texture (sharp fur detail, 35mm film grain) + colors/mood.
  A plain prompt gives a plain, old-looking image — the rich prompt is what makes
  it look modern and sharp.
- Same prompt + same seed returns the SAME cached image — always use a fresh
  random seed for a new image (or the seed he gives).
- Check the result is a real image before sending: `file out.jpg` must say JPEG/PNG, and quote its real size (bytes + dimensions from `identify` or `file`). Never send a JSON error as an image.
- Send the image back in the Telegram chat; name the file clearly (what it shows + seed).

## Limits — tell him honestly, never hide these

- The free Classic tier is SHARED and rate-limited: it returns HTTP 503 "at its limit" when busy — sometimes twice in a row. On 503, wait 15-30 seconds and retry (up to 3 times); it clears. If it still fails, say plainly "Pollinations is busy right now, try again in a bit" — never pretend the image is coming, never claim it is unlimited.
- Classic returns SMALLER than requested (asked 1024x1024, got 768x768) and stamps a small "pollinations.ai" mark in the corner. Do not promise 1024 or a clean image on the free tier.
- flux is good at photographic images but MANGLES TEXT inside images (garbled letters). Never put words in the prompt expecting them to render. For text on an image, generate the picture first, then burn the text on with Pillow/Raqm (see media-editing / persian-text-on-video) — never ask flux to draw the text.
- Prompts go to Pollinations, a third-party service — never send private or personal prompts (faces, private data).
- FLUX's licence restricts commercial use — say so if he asks about selling or commercial use.
- Nano Banana (Gemini image) is NOT free via API (Google lists the free tier as "Not available"; ~$0.039/image) — do NOT offer it as a free route and do not wire it. It is free only inside the Gemini app, which Hermes cannot use.

## FreeLLMAPI image route

- CHECKED on the box 2026-11-23: [result to be filled by the install task — does http://localhost:3001/v1/images/generations answer, and with which models?]. If it answers, prefer the native route (his own keys); otherwise use the Pollinations URL above.

## Rules

- Ask what the picture should show if he didn't say; keep the prompt in English (models do better in English) and translate his Persian description faithfully.
- One image per request unless he asks for more; for variations, change the seed, not the prompt.
- Never invent numbers — quote the real file size, dimensions and model from the check commands.
- If the image looks wrong (wrong subject, extra limbs, garbled text), say so plainly and offer one retry with a fixed prompt.
